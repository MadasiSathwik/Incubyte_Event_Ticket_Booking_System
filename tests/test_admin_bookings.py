import json
import sqlite3
from contextlib import closing
from datetime import UTC, datetime, timedelta

from fastapi import status
from fastapi.testclient import TestClient

from backend.main import app
from test_events import _register_and_log_in


def test_admin_bookings_requires_authentication_and_admin_role(tmp_path, monkeypatch):
    database_path = tmp_path / "tickets.sqlite3"
    monkeypatch.setenv("TICKETS_DB_PATH", str(database_path))

    with TestClient(app) as client:
        unauthenticated = client.get("/api/admin/bookings")
        assert unauthenticated.status_code == status.HTTP_401_UNAUTHORIZED

        invalid_token = client.get(
            "/api/admin/bookings", headers={"Authorization": "Bearer not-a-valid-token"}
        )
        assert invalid_token.status_code == status.HTTP_401_UNAUTHORIZED

        customer_headers = _register_and_log_in(client, "customer-blocked@example.com")
        forbidden = client.get("/api/admin/bookings", headers=customer_headers)
        assert forbidden.status_code == status.HTTP_403_FORBIDDEN


def test_admin_bookings_returns_empty_list_when_no_bookings_exist(tmp_path, monkeypatch):
    database_path = tmp_path / "tickets.sqlite3"
    monkeypatch.setenv("TICKETS_DB_PATH", str(database_path))

    with TestClient(app) as client:
        admin_headers = _register_and_log_in(
            client, "empty-bookings-admin@example.com", admin_database_path=database_path
        )
        empty_before_tables = client.get("/api/admin/bookings", headers=admin_headers)
        assert empty_before_tables.status_code == status.HTTP_200_OK
        assert empty_before_tables.json() == []

        created = client.post(
            "/api/events",
            headers=admin_headers,
            json={
                "event_code": "EVT-EMPTY-01",
                "name": "Acoustic Evening",
                "venue": "Studio Hall",
                "category": "music",
                "starts_at": (datetime.now(UTC) + timedelta(days=5)).isoformat(),
                "ticket_price": "199.00",
                "seats_available": 25,
            },
        )
        assert created.status_code == status.HTTP_201_CREATED

        empty_with_event = client.get("/api/admin/bookings", headers=admin_headers)
        assert empty_with_event.status_code == status.HTTP_200_OK
        assert empty_with_event.json() == []


def test_admin_bookings_lists_all_records_newest_first_without_price_drift_or_secrets(
    tmp_path, monkeypatch
):
    database_path = tmp_path / "tickets.sqlite3"
    monkeypatch.setenv("TICKETS_DB_PATH", str(database_path))

    now = datetime.now(UTC)
    jazz_event_payload = {
        "event_code": "EVT-JAZZ-01",
        "name": "Hyderabad Jazz Night",
        "venue": "City Hall",
        "category": "music",
        "starts_at": (now + timedelta(days=7)).isoformat(),
        "ticket_price": "249.50",
        "seats_available": 10,
    }
    tech_event_payload = {
        "event_code": "EVT-TECH-02",
        "name": "Tech Meetup",
        "venue": "Innovation Hub",
        "category": "conference",
        "starts_at": (now + timedelta(days=14)).isoformat(),
        "ticket_price": "150.00",
        "seats_available": 20,
    }

    customer_one_email = "first-customer@example.com"
    customer_two_email = "second-customer@example.com"
    admin_email = "admin-audit@example.com"

    with TestClient(app) as client:
        admin_headers = _register_and_log_in(
            client, admin_email, admin_database_path=database_path
        )
        customer_one_headers = _register_and_log_in(client, customer_one_email)
        customer_two_headers = _register_and_log_in(client, customer_two_email)

        jazz_created = client.post("/api/events", headers=admin_headers, json=jazz_event_payload)
        assert jazz_created.status_code == status.HTTP_201_CREATED
        jazz_event_id = jazz_created.json()["id"]

        tech_created = client.post("/api/events", headers=admin_headers, json=tech_event_payload)
        assert tech_created.status_code == status.HTTP_201_CREATED
        tech_event_id = tech_created.json()["id"]

        first_booking = client.post(
            f"/api/events/{jazz_event_id}/book",
            headers=customer_one_headers,
            json={"tickets": 2},
        )
        assert first_booking.status_code == status.HTTP_201_CREATED
        first_booking_id = first_booking.json()["id"]

        second_booking = client.post(
            f"/api/events/{tech_event_id}/book",
            headers=customer_two_headers,
            json={"tickets": 3},
        )
        assert second_booking.status_code == status.HTTP_201_CREATED
        second_booking_id = second_booking.json()["id"]

        third_booking = client.post(
            f"/api/events/{jazz_event_id}/book",
            headers=customer_one_headers,
            json={"tickets": 1},
        )
        assert third_booking.status_code == status.HTTP_201_CREATED
        third_booking_id = third_booking.json()["id"]

        cancelled = client.post(
            f"/api/bookings/{third_booking_id}/cancel", headers=customer_one_headers
        )
        assert cancelled.status_code == status.HTTP_200_OK

        # Booking 1 (2 seats) stays active while Booking 3 (1 seat) was cancelled -> 8 seats remain.
        price_update = client.put(
            f"/api/events/{jazz_event_id}",
            headers=admin_headers,
            json={
                **jazz_event_payload,
                "ticket_price": "399.00",
                "seats_available": 8,
            },
        )
        assert price_update.status_code == status.HTTP_200_OK

        response = client.get("/api/admin/bookings", headers=admin_headers)
        assert response.status_code == status.HTTP_200_OK

    records = response.json()
    assert isinstance(records, list)
    assert [record["id"] for record in records] == [
        third_booking_id,
        second_booking_id,
        first_booking_id,
    ]

    expected_keys = {
        "id",
        "customer_email",
        "event_id",
        "event_code",
        "event_name",
        "venue",
        "starts_at",
        "tickets",
        "total_price",
        "booked_at",
        "status",
    }

    for record in records:
        assert set(record.keys()) == expected_keys
        assert datetime.fromisoformat(record["starts_at"]).utcoffset() == timedelta(0)
        assert datetime.fromisoformat(record["booked_at"]).utcoffset() == timedelta(0)

    third_record, second_record, first_record = records

    assert third_record["customer_email"] == customer_one_email
    assert third_record["event_id"] == jazz_event_id
    assert third_record["event_code"] == jazz_event_payload["event_code"]
    assert third_record["event_name"] == jazz_event_payload["name"]
    assert third_record["venue"] == jazz_event_payload["venue"]
    assert third_record["starts_at"] == jazz_event_payload["starts_at"]
    assert third_record["tickets"] == 1
    assert third_record["total_price"] == "249.50"
    assert third_record["status"] == "cancelled"

    assert second_record["customer_email"] == customer_two_email
    assert second_record["event_id"] == tech_event_id
    assert second_record["event_code"] == tech_event_payload["event_code"]
    assert second_record["event_name"] == tech_event_payload["name"]
    assert second_record["venue"] == tech_event_payload["venue"]
    assert second_record["starts_at"] == tech_event_payload["starts_at"]
    assert second_record["tickets"] == 3
    assert second_record["total_price"] == "450.00"
    assert second_record["status"] == "confirmed"

    assert first_record["customer_email"] == customer_one_email
    assert first_record["event_id"] == jazz_event_id
    assert first_record["event_code"] == jazz_event_payload["event_code"]
    assert first_record["event_name"] == jazz_event_payload["name"]
    assert first_record["venue"] == jazz_event_payload["venue"]
    assert first_record["starts_at"] == jazz_event_payload["starts_at"]
    assert first_record["tickets"] == 2
    assert first_record["total_price"] == "499.00"
    assert first_record["status"] == "confirmed"

    serialized_payload = json.dumps(records)
    with closing(sqlite3.connect(database_path)) as connection:
        password_hashes = [
            row[0] for row in connection.execute("SELECT password_hash FROM users").fetchall()
        ]
        token_hashes = [
            row[0] for row in connection.execute("SELECT token_hash FROM sessions").fetchall()
        ]

    for secret in [
        *password_hashes,
        *token_hashes,
        admin_headers["Authorization"].removeprefix("Bearer "),
        customer_one_headers["Authorization"].removeprefix("Bearer "),
        customer_two_headers["Authorization"].removeprefix("Bearer "),
        "password_hash",
        "token_hash",
        "access_token",
    ]:
        assert secret not in serialized_payload

