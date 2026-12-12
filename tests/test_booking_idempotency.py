import sqlite3
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from datetime import UTC, datetime, timedelta
from threading import Barrier

import pytest
from fastapi import status
from fastapi.testclient import TestClient

from backend.main import app
from test_events import _register_and_log_in


PURCHASE_KEY = "checkout-a"


@pytest.fixture
def database_path(tmp_path, monkeypatch):
    path = tmp_path / "tickets.sqlite3"
    monkeypatch.setenv("TICKETS_DB_PATH", str(path))
    return path


@pytest.fixture
def admin(database_path):
    with TestClient(app) as client:
        client.headers.update(
            _register_and_log_in(client, "idempotency-admin@example.com", admin_database_path=database_path)
        )
        yield client


@pytest.fixture
def customer(database_path):
    with TestClient(app, raise_server_exceptions=False) as client:
        client.headers.update(_register_and_log_in(client, "idempotency-customer@example.com"))
        yield client


def _event_payload(event_code="IDEMPOTENCY-01", *, seats=10):
    return {
        "event_code": event_code,
        "name": "Evening Jazz",
        "venue": "Maple Hall",
        "category": "music",
        "starts_at": (datetime.now(UTC) + timedelta(days=7)).isoformat(),
        "ticket_price": "249.50",
        "seats_available": seats,
    }


def _created_id(response):
    assert response.status_code == status.HTTP_201_CREATED
    return response.json()["id"]


def _create_event(admin, event):
    return _created_id(admin.post("/api/events", json=event))


@pytest.fixture
def event_id(admin):
    return _create_event(admin, _event_payload())


def _book(client, event_id, *, key=PURCHASE_KEY, tickets=2, expected_price=None):
    headers = {"Idempotency-Key": key} if key is not None else {}
    payload = {"tickets": tickets}
    if expected_price is not None:
        payload["expected_ticket_price"] = expected_price
    return client.post(f"/api/events/{event_id}/book", headers=headers, json=payload)


def _booking_state(database_path, event_id):
    with closing(sqlite3.connect(database_path)) as connection:
        (seats,) = connection.execute(
            "SELECT seats_available FROM events WHERE id = ?", (event_id,)
        ).fetchone()
        bookings_exist = connection.execute(
            "SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'bookings'"
        ).fetchone()
        bookings = (
            connection.execute(
                "SELECT id, tickets, status FROM bookings WHERE event_id = ? ORDER BY id", (event_id,)
            ).fetchall()
            if bookings_exist
            else []
        )
    return seats, bookings


def test_same_key_replays_original_booking_and_deducts_seats_once(customer, event_id, database_path):
    original = _book(customer, event_id)
    original_id = _created_id(original)
    replay = _book(customer, event_id)

    assert replay.status_code == status.HTTP_201_CREATED
    assert (replay.json(), _booking_state(database_path, event_id)) == (
        original.json(), (8, [(original_id, 2, "confirmed")])
    )


def test_replay_returns_original_booking_even_when_sold_out(customer, admin, database_path):
    event_id = _create_event(admin, _event_payload(seats=2))
    original = _book(customer, event_id)
    original_id = _created_id(original)
    sold_out = (0, [(original_id, 2, "confirmed")])
    assert _booking_state(database_path, event_id) == sold_out

    replay = _book(customer, event_id)

    assert replay.status_code == status.HTTP_201_CREATED
    assert replay.json() == original.json()
    assert _booking_state(database_path, event_id) == sold_out


def test_same_key_with_different_quantity_conflicts_without_writes(customer, event_id, database_path):
    original_id = _created_id(_book(customer, event_id))

    conflict = _book(customer, event_id, tickets=3)

    assert (conflict.status_code, _booking_state(database_path, event_id)) == (
        status.HTTP_409_CONFLICT, (8, [(original_id, 2, "confirmed")])
    )


def test_same_key_with_different_event_conflicts_without_writes(customer, admin, event_id, database_path):
    other_event_id = _create_event(admin, _event_payload("IDEMPOTENCY-02"))
    original_id = _created_id(_book(customer, event_id))

    conflict = _book(customer, other_event_id)

    assert (conflict.status_code, _booking_state(database_path, other_event_id)) == (
        status.HTTP_409_CONFLICT, (10, [])
    )
    assert _booking_state(database_path, event_id) == (8, [(original_id, 2, "confirmed")])


def test_same_key_with_different_expected_price_conflicts_even_if_price_matches_event(
    customer, admin, database_path
):
    event = _event_payload()
    event_id = _create_event(admin, event)
    original_id = _created_id(_book(customer, event_id, expected_price="249.50"))
    updated = admin.put(
        f"/api/events/{event_id}", json={**event, "ticket_price": "399.00", "seats_available": 8}
    )
    assert updated.status_code == status.HTTP_200_OK

    conflict = _book(customer, event_id, expected_price="399.00")

    assert (conflict.status_code, _booking_state(database_path, event_id)) == (
        status.HTTP_409_CONFLICT, (8, [(original_id, 2, "confirmed")])
    )


def test_same_key_with_equivalent_decimal_price_replays_original_booking(customer, event_id, database_path):
    original = _book(customer, event_id, expected_price="249.50")
    original_id = _created_id(original)

    replay = _book(customer, event_id, expected_price="249.5")

    assert replay.status_code == status.HTTP_201_CREATED
    assert (replay.json(), _booking_state(database_path, event_id)) == (
        original.json(), (8, [(original_id, 2, "confirmed")])
    )


def test_different_customers_can_use_same_key_independently(customer, event_id, database_path):
    first_id = _created_id(_book(customer, event_id))
    with TestClient(app) as other:
        other.headers.update(_register_and_log_in(other, "idempotency-other@example.com"))
        second_id = _created_id(_book(other, event_id))
        other_history = other.get("/api/bookings/me")
        assert other_history.status_code == status.HTTP_200_OK
        assert [booking["id"] for booking in other_history.json()] == [second_id]

    assert first_id != second_id
    customer_history = customer.get("/api/bookings/me")
    assert customer_history.status_code == status.HTTP_200_OK
    assert [booking["id"] for booking in customer_history.json()] == [first_id]
    assert _booking_state(database_path, event_id) == (
        6, [(first_id, 2, "confirmed"), (second_id, 2, "confirmed")]
    )


def test_different_keys_allow_separate_purchases_by_same_customer(customer, event_id, database_path):
    first_id = _created_id(_book(customer, event_id))
    second_id = _created_id(_book(customer, event_id, key="checkout-b"))

    assert first_id != second_id
    assert _booking_state(database_path, event_id) == (
        6, [(first_id, 2, "confirmed"), (second_id, 2, "confirmed")]
    )


def test_tickets_only_requests_remain_separate_purchases(customer, event_id, database_path):
    first_id = _created_id(_book(customer, event_id, key=None))
    second_id = _created_id(_book(customer, event_id, key=None))

    assert first_id != second_id
    assert _booking_state(database_path, event_id) == (
        6, [(first_id, 2, "confirmed"), (second_id, 2, "confirmed")]
    )


def test_concurrent_identical_requests_share_one_booking_and_seat_deduction(customer, event_id, database_path):
    ready = Barrier(2)

    def submit():
        with TestClient(app, headers=customer.headers, raise_server_exceptions=False) as worker:
            ready.wait(timeout=10)
            return _book(worker, event_id)

    with ThreadPoolExecutor(max_workers=2) as executor:
        first = executor.submit(submit)
        second = executor.submit(submit)
        responses = [first.result(), second.result()]

    ids = [_created_id(response) for response in responses]
    assert (len(set(ids)), _booking_state(database_path, event_id)) == (
        1, (8, [(ids[0], 2, "confirmed")])
    )


def test_insufficient_seats_leaves_key_available_for_retry(customer, admin, database_path):
    event_id = _create_event(admin, _event_payload(seats=1))

    rejected = _book(customer, event_id)

    assert rejected.status_code == status.HTTP_409_CONFLICT
    assert _booking_state(database_path, event_id) == (1, [])
    added = admin.post(f"/api/events/{event_id}/add-seats", json={"seats": 1})
    assert added.status_code == status.HTTP_200_OK

    booking_id = _created_id(_book(customer, event_id))
    assert _booking_state(database_path, event_id) == (0, [(booking_id, 2, "confirmed")])


def test_failed_booking_insert_rolls_back_and_leaves_key_available(customer, event_id, database_path):
    seed_id = _created_id(_book(customer, event_id, key=None))
    before = (8, [(seed_id, 2, "confirmed")])
    with closing(sqlite3.connect(database_path)) as connection, connection:
        connection.execute(
            """CREATE TRIGGER fail_booking_insert BEFORE INSERT ON bookings
               BEGIN SELECT RAISE(ABORT, 'test booking insert failure'); END"""
        )

    failed = _book(customer, event_id)

    assert failed.status_code == status.HTTP_500_INTERNAL_SERVER_ERROR
    assert _booking_state(database_path, event_id) == before
    with closing(sqlite3.connect(database_path)) as connection, connection:
        connection.execute("DROP TRIGGER fail_booking_insert")

    retry_id = _created_id(_book(customer, event_id, tickets=3))
    assert _booking_state(database_path, event_id) == (
        5, [(seed_id, 2, "confirmed"), (retry_id, 3, "confirmed")]
    )


def test_replay_after_cancellation_keeps_original_booking_cancelled(customer, event_id, database_path):
    original = _book(customer, event_id)
    original_id = _created_id(original)
    cancelled = customer.post(f"/api/bookings/{original_id}/cancel")
    assert cancelled.status_code == status.HTTP_200_OK
    restored = (10, [(original_id, 2, "cancelled")])
    assert _booking_state(database_path, event_id) == restored

    replay = _book(customer, event_id)

    assert replay.status_code == status.HTTP_201_CREATED
    assert (replay.json(), _booking_state(database_path, event_id)) == (original.json(), restored)
