import sqlite3
from contextlib import closing
from datetime import UTC, datetime, timedelta

import pytest
from fastapi import status
from fastapi.testclient import TestClient

from backend.main import app
from test_events import _register_and_log_in


SQLITE_MAX_INTEGER = 2**63 - 1


@pytest.fixture
def database_path(tmp_path, monkeypatch):
    path = tmp_path / "tickets.sqlite3"
    monkeypatch.setenv("TICKETS_DB_PATH", str(path))
    return path


@pytest.fixture
def admin(database_path):
    with TestClient(app) as client:
        client.headers.update(
            _register_and_log_in(client, "capacity-admin@example.com", admin_database_path=database_path)
        )
        yield client


@pytest.fixture
def customer(database_path):
    with TestClient(app) as client:
        client.headers.update(_register_and_log_in(client, "capacity-customer@example.com"))
        yield client


def _create_event(admin, seats, *, event_code="CAPACITY-01"):
    event = {
        "event_code": event_code,
        "name": "Evening Jazz",
        "venue": "Maple Hall",
        "category": "music",
        "starts_at": (datetime.now(UTC) + timedelta(days=7)).isoformat(),
        "ticket_price": "0.00",
        "seats_available": seats,
    }
    response = admin.post("/api/events", json=event)
    assert response.status_code == status.HTTP_201_CREATED
    return response.json()["id"]


def _book(customer, event_id, tickets):
    response = customer.post(f"/api/events/{event_id}/book", json={"tickets": tickets})
    assert response.status_code == status.HTTP_201_CREATED
    return response.json()["id"]


def _add_seats(admin, event_id, seats):
    return admin.post(f"/api/events/{event_id}/add-seats", json={"seats": seats})


def _cancel(customer, booking_id):
    return customer.post(f"/api/bookings/{booking_id}/cancel")


def _event_state(database_path, event_id):
    with closing(sqlite3.connect(f"{database_path.as_uri()}?mode=ro", uri=True)) as connection:
        connection.row_factory = sqlite3.Row
        event = connection.execute("SELECT * FROM events WHERE id = ?", (event_id,)).fetchone()
        bookings_exist = connection.execute(
            "SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'bookings'"
        ).fetchone()
        bookings = (
            connection.execute("SELECT * FROM bookings WHERE event_id = ? ORDER BY id", (event_id,)).fetchall()
            if bookings_exist
            else []
        )
    return dict(event), [dict(booking) for booking in bookings]


def test_maximum_capacity_rejects_addition_and_leaves_booking_cancellable(admin, customer, database_path):
    event_id = _create_event(admin, SQLITE_MAX_INTEGER)
    booking_id = _book(customer, event_id, tickets=1)
    before = _event_state(database_path, event_id)
    assert before[0]["seats_available"] == SQLITE_MAX_INTEGER - 1

    addition = _add_seats(admin, event_id, seats=1)
    after_addition = _event_state(database_path, event_id)
    cancellation = _cancel(customer, booking_id)
    restored_event, restored_bookings = _event_state(database_path, event_id)

    assert (
        addition.status_code, after_addition[0]["seats_available"], after_addition == before,
        cancellation.status_code, restored_event["seats_available"], restored_bookings[0]["status"],
    ) == (
        status.HTTP_409_CONFLICT, SQLITE_MAX_INTEGER - 1, True,
        status.HTTP_200_OK, SQLITE_MAX_INTEGER, "cancelled",
    )
    assert restored_bookings == [{**before[1][0], "status": "cancelled"}]


def test_addition_counts_every_confirmed_booking_for_the_event(admin, customer, database_path):
    event_id = _create_event(admin, SQLITE_MAX_INTEGER - 1)
    first_id = _book(customer, event_id, tickets=2)
    with TestClient(app) as other_customer:
        other_customer.headers.update(_register_and_log_in(other_customer, "capacity-other@example.com"))
        second_id = _book(other_customer, event_id, tickets=3)

    before = _event_state(database_path, event_id)
    assert [(row["id"], row["tickets"], row["status"]) for row in before[1]] == [
        (first_id, 2, "confirmed"), (second_id, 3, "confirmed")
    ]
    assert before[0]["seats_available"] == SQLITE_MAX_INTEGER - 6

    addition = _add_seats(admin, event_id, seats=2)
    after = _event_state(database_path, event_id)

    assert (addition.status_code, after[0]["seats_available"], after == before) == (
        status.HTTP_409_CONFLICT, SQLITE_MAX_INTEGER - 6, True
    )


def test_addition_does_not_count_cancelled_bookings_as_outstanding(admin, customer, database_path):
    event_id = _create_event(admin, SQLITE_MAX_INTEGER - 1)
    cancelled_id = _book(customer, event_id, tickets=2)
    confirmed_id = _book(customer, event_id, tickets=3)
    assert _cancel(customer, cancelled_id).status_code == status.HTTP_200_OK
    before = _event_state(database_path, event_id)
    assert [(row["id"], row["status"]) for row in before[1]] == [
        (cancelled_id, "cancelled"), (confirmed_id, "confirmed")
    ]

    addition = _add_seats(admin, event_id, seats=1)

    assert addition.status_code == status.HTTP_200_OK
    assert addition.json()["seats_available"] == SQLITE_MAX_INTEGER - 3
    assert _event_state(database_path, event_id) == (
        {**before[0], "seats_available": SQLITE_MAX_INTEGER - 3}, before[1]
    )


@pytest.mark.parametrize("capacity", [10, SQLITE_MAX_INTEGER - 4], ids=["ordinary", "exact-limit"])
def test_valid_seat_addition_and_cancellation_restore_full_capacity(admin, customer, database_path, capacity):
    event_id = _create_event(admin, capacity)
    booking_id = _book(customer, event_id, tickets=3)
    before = _event_state(database_path, event_id)
    assert before[0]["seats_available"] == capacity - 3

    addition = _add_seats(admin, event_id, seats=4)
    assert addition.status_code == status.HTTP_200_OK
    assert addition.json()["seats_available"] == capacity + 4 - 3
    assert _event_state(database_path, event_id) == (
        {**before[0], "seats_available": capacity + 4 - 3}, before[1]
    )

    cancellation = _cancel(customer, booking_id)
    assert cancellation.status_code == status.HTTP_200_OK
    assert _event_state(database_path, event_id) == (
        {**before[0], "seats_available": capacity + 4}, [{**before[1][0], "status": "cancelled"}]
    )


def test_addition_exceeding_maximum_without_bookings_preserves_event(admin, database_path):
    event_id = _create_event(admin, SQLITE_MAX_INTEGER)
    before = _event_state(database_path, event_id)

    addition = _add_seats(admin, event_id, seats=1)

    assert addition.status_code == status.HTTP_409_CONFLICT
    assert _event_state(database_path, event_id) == before


def test_confirmed_bookings_for_another_event_do_not_consume_capacity(admin, customer, database_path):
    target_id = _create_event(admin, SQLITE_MAX_INTEGER - 1)
    other_id = _create_event(admin, 10, event_code="CAPACITY-02")
    _book(customer, target_id, tickets=1)
    _book(customer, other_id, tickets=5)
    target_before = _event_state(database_path, target_id)
    other_before = _event_state(database_path, other_id)

    addition = _add_seats(admin, target_id, seats=1)

    assert addition.status_code == status.HTTP_200_OK
    assert addition.json()["seats_available"] == SQLITE_MAX_INTEGER - 1
    assert _event_state(database_path, target_id) == (
        {**target_before[0], "seats_available": SQLITE_MAX_INTEGER - 1}, target_before[1]
    )
    assert _event_state(database_path, other_id) == other_before
