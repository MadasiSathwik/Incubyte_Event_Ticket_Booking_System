from datetime import UTC, datetime, timedelta

import pytest
from fastapi import status
from fastapi.testclient import TestClient

from backend.main import app
from test_events import _register_and_log_in


def _get_listed_event(client):
    response = client.get("/api/events")
    assert response.status_code == status.HTTP_200_OK
    (event,) = response.json()
    return event


@pytest.fixture
def repriced_event(tmp_path, monkeypatch):
    database_path = tmp_path / "tickets.sqlite3"
    monkeypatch.setenv("TICKETS_DB_PATH", str(database_path))
    event = {
        "event_code": "BOOKING-PRICE-01",
        "name": "Evening Jazz",
        "venue": "Maple Hall",
        "category": "music",
        "starts_at": (datetime.now(UTC) + timedelta(days=7)).isoformat(),
        "ticket_price": "249.50",
        "seats_available": 10,
    }

    with TestClient(app) as client:
        admin_headers = _register_and_log_in(
            client, "booking-price-admin@example.com", admin_database_path=database_path
        )
        created = client.post("/api/events", headers=admin_headers, json=event)
        assert created.status_code == status.HTTP_201_CREATED
        event_id = created.json()["id"]

        client.headers.update(_register_and_log_in(client, "booking-price-customer@example.com"))
        viewed_event = _get_listed_event(client)
        assert viewed_event["id"] == event_id
        assert viewed_event["ticket_price"] == "249.50"
        assert viewed_event["seats_available"] == 10

        updated = client.put(
            f"/api/events/{event_id}", headers=admin_headers, json={**event, "ticket_price": "399.00"}
        )
        assert updated.status_code == status.HTTP_200_OK
        yield client, viewed_event


def test_booking_rejects_stale_expected_price_without_changing_inventory(repriced_event):
    client, viewed_event = repriced_event
    response = client.post(
        f"/api/events/{viewed_event['id']}/book",
        json={"tickets": 2, "expected_ticket_price": viewed_event["ticket_price"]},
    )

    assert response.status_code == status.HTTP_409_CONFLICT
    detail = response.json()["detail"].casefold()
    assert "price" in detail and "changed" in detail
    assert _get_listed_event(client)["seats_available"] == 10
    bookings = client.get("/api/bookings/me")
    assert bookings.status_code == status.HTTP_200_OK
    assert bookings.json() == []


@pytest.mark.parametrize(
    "booking_payload",
    [
        pytest.param({"tickets": 2, "expected_ticket_price": "399.00"}, id="current-price"),
        pytest.param({"tickets": 2}, id="tickets-only"),
    ],
)
def test_booking_uses_updated_ticket_price(repriced_event, booking_payload):
    client, viewed_event = repriced_event
    event_id = viewed_event["id"]
    response = client.post(f"/api/events/{event_id}/book", json=booking_payload)

    assert response.status_code == status.HTTP_201_CREATED
    assert _get_listed_event(client)["seats_available"] == 8
    bookings = client.get("/api/bookings/me")
    assert bookings.status_code == status.HTTP_200_OK
    (booking,) = bookings.json()
    assert booking["id"] == response.json()["id"]
    assert booking["event_id"] == event_id
    assert booking["tickets"] == 2
    assert booking["total_price"] == "798.00"
