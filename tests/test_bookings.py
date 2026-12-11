import sqlite3
from contextlib import closing
from datetime import UTC, datetime, timedelta

from fastapi import status
from fastapi.testclient import TestClient

from backend.main import app
from test_events import _register_and_log_in


def test_booking_two_tickets_creates_booking_and_reduces_seats(tmp_path, monkeypatch):
    database_path = tmp_path / "tickets.sqlite3"
    monkeypatch.setenv("TICKETS_DB_PATH", str(database_path))
    customer_email = "booking-fan@example.com"
    event = {
        "event_code": "BOOKING-01",
        "name": "Evening Jazz",
        "venue": "Maple Hall",
        "category": "music",
        "starts_at": (datetime.now(UTC) + timedelta(days=7)).isoformat(),
        "ticket_price": 249.50,
        "seats_available": 5,
    }

    with TestClient(app) as client:
        admin_headers = _register_and_log_in(
            client, "booking-admin@example.com", admin_database_path=database_path
        )
        created = client.post("/api/events", headers=admin_headers, json=event)
        assert created.status_code == status.HTTP_201_CREATED
        event_id = created.json()["id"]

        customer_headers = _register_and_log_in(client, customer_email)
        response = client.post(
            f"/api/events/{event_id}/book", headers=customer_headers, json={"tickets": 2}
        )

    assert response.status_code == status.HTTP_201_CREATED

    with closing(sqlite3.connect(database_path)) as connection:
        remaining_seats = connection.execute(
            "SELECT seats_available FROM events WHERE id = ?", (event_id,)
        ).fetchone()
        bookings = connection.execute(
            """SELECT tickets, total_price_minor_units, booked_at, status
               FROM bookings WHERE event_id = ? AND user_email = ?""",
            (event_id, customer_email),
        ).fetchall()

    assert remaining_seats == (3,)
    assert len(bookings) == 1
    tickets, total_price_minor_units, booked_at, booking_status = bookings[0]
    assert tickets == 2
    assert total_price_minor_units == 49900
    assert datetime.fromisoformat(booked_at).utcoffset() == timedelta(0)
    assert booking_status == "confirmed"
