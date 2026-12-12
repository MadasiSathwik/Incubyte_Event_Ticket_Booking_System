from datetime import UTC, datetime, timedelta

from fastapi import status
from fastapi.testclient import TestClient

from backend.main import app
from test_events import _register_and_log_in


def test_deleted_event_id_cannot_be_used_to_book_replacement(tmp_path, monkeypatch):
    database_path = tmp_path / "tickets.sqlite3"
    monkeypatch.setenv("TICKETS_DB_PATH", str(database_path))
    original_event = {
        "event_code": "IDENTITY-ORIGINAL",
        "name": "Evening Jazz",
        "venue": "Maple Hall",
        "category": "music",
        "starts_at": (datetime.now(UTC) + timedelta(days=7)).isoformat(),
        "ticket_price": "249.50",
        "seats_available": 5,
    }
    replacement_event = {
        **original_event,
        "event_code": "IDENTITY-REPLACEMENT",
        "name": "Morning Quartet",
        "seats_available": 8,
    }

    with TestClient(app) as client:
        admin_headers = _register_and_log_in(
            client, "identity-admin@example.com", admin_database_path=database_path
        )
        created = client.post("/api/events", headers=admin_headers, json=original_event)
        assert created.status_code == status.HTTP_201_CREATED

        customer_headers = _register_and_log_in(client, "identity-customer@example.com")
        events = client.get("/api/events", headers=customer_headers)
        assert events.status_code == status.HTTP_200_OK
        (listed_event,) = events.json()
        assert listed_event["event_code"] == original_event["event_code"]
        original_event_id = listed_event["id"]

        deleted = client.delete(f"/api/events/{original_event_id}", headers=admin_headers)
        assert deleted.status_code == status.HTTP_204_NO_CONTENT
        replacement = client.post("/api/events", headers=admin_headers, json=replacement_event)
        assert replacement.status_code == status.HTTP_201_CREATED
        replacement_event_id = replacement.json()["id"]

        booking = client.post(
            f"/api/events/{original_event_id}/book", headers=customer_headers, json={"tickets": 2}
        )
        assert booking.status_code == status.HTTP_404_NOT_FOUND, (
            f"Deleted event ID {original_event_id}, replacement event ID {replacement_event_id}"
        )
        assert replacement_event_id != original_event_id

        events = client.get("/api/events", headers=customer_headers)
        assert events.status_code == status.HTTP_200_OK
        (listed_replacement,) = events.json()
        assert listed_replacement["id"] == replacement_event_id
        assert listed_replacement["seats_available"] == replacement_event["seats_available"]

        bookings = client.get("/api/bookings/me", headers=customer_headers)
        assert bookings.status_code == status.HTTP_200_OK
        assert bookings.json() == []
