import sqlite3
from contextlib import closing
from datetime import UTC, datetime, timedelta

import pytest
from fastapi import status
from fastapi.testclient import TestClient

from backend.main import app
from test_events import _register_and_log_in


CUSTOMER_EMAIL = "permissions-customer@example.com"


@pytest.fixture
def role_client(tmp_path, monkeypatch):
    database_path = tmp_path / "tickets.sqlite3"
    monkeypatch.setenv("TICKETS_DB_PATH", str(database_path))
    with TestClient(app) as client:
        admin_headers = _register_and_log_in(
            client, "permissions-admin@example.com", admin_database_path=database_path
        )
        customer_headers = _register_and_log_in(client, CUSTOMER_EMAIL)
        yield client, database_path, admin_headers, customer_headers


@pytest.fixture
def booked_event(role_client):
    client, _, admin_headers, customer_headers = role_client
    event = {
        "event_code": "ROLE-PERMISSIONS-01",
        "name": "Evening Jazz",
        "venue": "Maple Hall",
        "category": "concert",
        "starts_at": (datetime.now(UTC) + timedelta(days=7)).isoformat(),
        "ticket_price": "249.50",
        "seats_available": 5,
    }
    created = client.post("/api/events", headers=admin_headers, json=event)
    assert created.status_code == status.HTTP_201_CREATED
    event_id = created.json()["id"]

    booked = client.post(
        f"/api/events/{event_id}/book", headers=customer_headers, json={"tickets": 2}
    )
    assert booked.status_code == status.HTTP_201_CREATED
    return event, event_id, booked.json()["id"]


def _event_and_booking_state(database_path):
    with closing(sqlite3.connect(database_path)) as connection:
        events = connection.execute("SELECT * FROM events ORDER BY id").fetchall()
        bookings = connection.execute("SELECT * FROM bookings ORDER BY id").fetchall()
    return events, bookings


@pytest.mark.parametrize(
    ("method", "path", "payload"),
    [
        pytest.param("POST", "/api/events/{event_id}/book", {"tickets": 1}, id="book"),
        pytest.param("GET", "/api/bookings/me", None, id="history"),
        pytest.param("POST", "/api/bookings/{booking_id}/cancel", None, id="cancel"),
    ],
)
def test_admin_cannot_use_customer_booking_routes(role_client, booked_event, method, path, payload):
    client, database_path, _, customer_headers = role_client
    _, event_id, booking_id = booked_event
    # The existing session still owns the booking after the account becomes an admin.
    with closing(sqlite3.connect(database_path)) as connection, connection:
        connection.execute("UPDATE users SET role = ? WHERE email = ?", ("admin", CUSTOMER_EMAIL))
    before = _event_and_booking_state(database_path)

    response = client.request(
        method,
        path.format(event_id=event_id, booking_id=booking_id),
        headers=customer_headers,
        json=payload,
    )

    assert response.status_code == status.HTTP_403_FORBIDDEN
    assert _event_and_booking_state(database_path) == before


def test_customer_cannot_manage_events(role_client, booked_event):
    client, database_path, admin_headers, customer_headers = role_client
    event, event_id, _ = booked_event
    unbooked = client.post(
        "/api/events", headers=admin_headers, json={**event, "event_code": "ROLE-UNBOOKED-01"}
    )
    assert unbooked.status_code == status.HTTP_201_CREATED
    unbooked_id = unbooked.json()["id"]
    before = _event_and_booking_state(database_path)

    for method, path, payload in (
        ("POST", "/api/events", {**event, "event_code": "ROLE-BLOCKED-01"}),
        ("PUT", f"/api/events/{event_id}", {**event, "venue": "Hall B", "seats_available": 3}),
        ("DELETE", f"/api/events/{unbooked_id}", None),
        ("POST", f"/api/events/{event_id}/add-seats", {"seats": 2}),
    ):
        response = client.request(method, path, headers=customer_headers, json=payload)
        assert response.status_code == status.HTTP_403_FORBIDDEN, f"{method} {path}"
        assert _event_and_booking_state(database_path) == before


def test_admin_and_customer_can_both_view_events(role_client, booked_event):
    client, _, admin_headers, customer_headers = role_client
    _, event_id, _ = booked_event

    for headers in (admin_headers, customer_headers):
        response = client.get("/api/events", headers=headers)
        assert response.status_code == status.HTTP_200_OK
        assert [event["id"] for event in response.json()] == [event_id]
        assert response.json()[0]["seats_available"] == 3
