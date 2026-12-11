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


def test_my_bookings_returns_only_the_signed_in_users_bookings(tmp_path, monkeypatch):
    database_path = tmp_path / "tickets.sqlite3"
    monkeypatch.setenv("TICKETS_DB_PATH", str(database_path))
    event = {
        "event_code": "BOOKING-HISTORY-01",
        "name": "Evening Jazz",
        "venue": "Maple Hall",
        "category": "music",
        "starts_at": (datetime.now(UTC) + timedelta(days=7)).isoformat(),
        "ticket_price": 249.50,
        "seats_available": 5,
    }

    with TestClient(app) as client:
        admin_headers = _register_and_log_in(
            client, "history-admin@example.com", admin_database_path=database_path
        )
        created = client.post("/api/events", headers=admin_headers, json=event)
        assert created.status_code == status.HTTP_201_CREATED
        event_id = created.json()["id"]
        booking_path = f"/api/events/{event_id}/book"

        first_headers = _register_and_log_in(client, "history-first@example.com")
        second_headers = _register_and_log_in(client, "history-second@example.com")

        first_booking = client.post(booking_path, headers=first_headers, json={"tickets": 2})
        assert first_booking.status_code == status.HTTP_201_CREATED
        first_booking_id = first_booking.json()["id"]

        second_booking = client.post(booking_path, headers=second_headers, json={"tickets": 1})
        assert second_booking.status_code == status.HTTP_201_CREATED
        second_booking_id = second_booking.json()["id"]
        assert first_booking_id != second_booking_id

        for headers, booking_id, tickets in (
            (first_headers, first_booking_id, 2),
            (second_headers, second_booking_id, 1),
        ):
            response = client.get("/api/bookings/me", headers=headers)
            assert response.status_code == status.HTTP_200_OK
            bookings = response.json()
            assert isinstance(bookings, list)
            assert [booking["id"] for booking in bookings] == [booking_id]
            assert bookings[0]["tickets"] == tickets
            assert bookings[0]["status"] == "confirmed"


def test_customer_can_cancel_own_booking_and_restore_seats(tmp_path, monkeypatch):
    database_path = tmp_path / "tickets.sqlite3"
    monkeypatch.setenv("TICKETS_DB_PATH", str(database_path))
    event = {
        "event_code": "BOOKING-CANCEL-01",
        "name": "Evening Jazz",
        "venue": "Maple Hall",
        "category": "music",
        "starts_at": (datetime.now(UTC) + timedelta(days=7)).isoformat(),
        "ticket_price": 249.50,
        "seats_available": 5,
    }

    with TestClient(app) as client:
        admin_headers = _register_and_log_in(
            client, "cancel-admin@example.com", admin_database_path=database_path
        )
        created = client.post("/api/events", headers=admin_headers, json=event)
        assert created.status_code == status.HTTP_201_CREATED
        event_id = created.json()["id"]

        customer_headers = _register_and_log_in(client, "cancel-fan@example.com")
        booked = client.post(
            f"/api/events/{event_id}/book", headers=customer_headers, json={"tickets": 2}
        )
        assert booked.status_code == status.HTTP_201_CREATED
        booking_id = booked.json()["id"]

        events = client.get("/api/events", headers=customer_headers)
        assert events.status_code == status.HTTP_200_OK
        booked_seats = [item["seats_available"] for item in events.json() if item["id"] == event_id]
        assert booked_seats == [3]

        cancelled = client.post(f"/api/bookings/{booking_id}/cancel", headers=customer_headers)
        assert cancelled.status_code == status.HTTP_200_OK

        history = client.get("/api/bookings/me", headers=customer_headers)
        assert history.status_code == status.HTTP_200_OK
        booking_statuses = [item["status"] for item in history.json() if item["id"] == booking_id]
        assert booking_statuses == ["cancelled"]

        events = client.get("/api/events", headers=customer_headers)
        assert events.status_code == status.HTTP_200_OK
        restored_seats = [item["seats_available"] for item in events.json() if item["id"] == event_id]
        assert restored_seats == [5]
