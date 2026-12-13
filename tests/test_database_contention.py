import sqlite3
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing, contextmanager
from secrets import token_urlsafe
from threading import Barrier

import pytest
from fastapi import status
from fastapi.testclient import TestClient

from backend.main import app
from test_booking_idempotency import _created_id, _event_payload
from test_event_release import _state
from test_events import _register_and_log_in


BUSY_DETAIL = "Service temporarily busy. Please try again."
BOOKING_KEY = "contention-checkout"


@pytest.fixture
def database_path(tmp_path, monkeypatch):
    path = tmp_path / "contention.sqlite3"
    monkeypatch.setenv("TICKETS_DB_PATH", str(path))
    return path


@pytest.fixture
def client(database_path):
    with TestClient(app, raise_server_exceptions=False) as test_client:
        yield test_client


@pytest.fixture
def admin_headers(client, database_path):
    return _register_and_log_in(client, "contention-admin@example.com", admin_database_path=database_path)


@pytest.fixture
def customer_headers(client):
    return _register_and_log_in(client, "contention-customer@example.com")


@pytest.fixture
def event_id(client, admin_headers):
    return _created_id(client.post("/api/events", headers=admin_headers, json=_event_payload(seats=3)))


@contextmanager
def _hold_writer(database_path, monkeypatch, *, shared_cache=False):
    connect = sqlite3.connect
    target = f"{database_path.as_uri()}?cache=shared" if shared_cache else database_path

    def connect_with_short_wait(database, *args, **kwargs):
        if str(database) != str(database_path):
            return connect(database, *args, **kwargs)
        if shared_cache:
            kwargs["uri"] = True
        connection = connect(target, *args, **kwargs)
        connection.execute("PRAGMA busy_timeout = 50")
        return connection

    with closing(connect(target, uri=shared_cache, timeout=0)) as lock_owner:
        lock_owner.execute("BEGIN IMMEDIATE")
        try:
            with closing(connect(target, uri=shared_cache, timeout=0)) as contender:
                with pytest.raises(sqlite3.OperationalError) as error:
                    contender.execute("BEGIN IMMEDIATE")
            expected_code = sqlite3.SQLITE_LOCKED if shared_cache else sqlite3.SQLITE_BUSY
            assert error.value.sqlite_errorcode & 0xFF == expected_code
            with monkeypatch.context() as patch:
                patch.setattr(sqlite3, "connect", connect_with_short_wait)
                yield
        finally:
            lock_owner.rollback()


def _assert_retryable(response):
    assert (response.status_code, response.headers.get("Retry-After")) == (
        status.HTTP_503_SERVICE_UNAVAILABLE, "1",
    )
    assert response.headers.get("Content-Type", "").split(";", 1)[0] == "application/json"
    safe_body = response.json() == {"detail": BUSY_DETAIL}
    assert safe_body, "Expected only the public busy detail in the JSON response"


def _database_dump(database_path):
    with closing(sqlite3.connect(f"{database_path.as_uri()}?mode=ro", uri=True)) as connection:
        return tuple(connection.iterdump())


def _order_state(database_path):
    state = _state(database_path)
    (event,) = state["events"]
    bookings = [(row["id"], row["tickets"], row["status"]) for row in state["bookings"]]
    idempotent_booking_ids = [row["booking_id"] for row in state["booking_idempotency"]]
    return event["seats_available"], bookings, idempotent_booking_ids


def _book(client, event_id, headers, *, key=BOOKING_KEY):
    return client.post(
        f"/api/events/{event_id}/book",
        headers={**headers, "Idempotency-Key": key},
        json={"tickets": 1},
    )


@pytest.mark.parametrize("shared_cache", [False, True], ids=["busy", "locked-shared-cache"])
def test_booking_contention_preserves_inventory_and_allows_keyed_retry(
    client, event_id, customer_headers, database_path, monkeypatch, shared_cache,
):
    with _hold_writer(database_path, monkeypatch, shared_cache=shared_cache):
        blocked = _book(client, event_id, customer_headers)

    assert _order_state(database_path) == (3, [], [])
    retry = _book(client, event_id, customer_headers)
    booking_id = _created_id(retry)
    replay = _book(client, event_id, customer_headers)
    assert _created_id(replay) == booking_id
    assert _order_state(database_path) == (2, [(booking_id, 1, "confirmed")], [booking_id])
    _assert_retryable(blocked)


def test_cancellation_contention_preserves_booking_until_retry(
    client, event_id, customer_headers, database_path, monkeypatch,
):
    booking_id = _created_id(_book(client, event_id, customer_headers))
    path = f"/api/bookings/{booking_id}/cancel"
    with _hold_writer(database_path, monkeypatch):
        blocked = client.post(path, headers=customer_headers)

    assert _order_state(database_path) == (2, [(booking_id, 1, "confirmed")], [booking_id])
    retry = client.post(path, headers=customer_headers)
    assert retry.status_code == status.HTTP_200_OK
    repeated = client.post(path, headers=customer_headers)
    assert repeated.status_code == status.HTTP_409_CONFLICT
    assert repeated.json()["detail"] == "Booking is already cancelled"
    assert "Retry-After" not in repeated.headers
    assert _order_state(database_path) == (3, [(booking_id, 1, "cancelled")], [booking_id])
    _assert_retryable(blocked)


@pytest.mark.parametrize("operation", ["create", "edit", "add-seats", "delete"])
def test_admin_write_contention_preserves_stored_state(client, admin_headers, database_path, monkeypatch, operation):
    payload = _event_payload(seats=3)
    if operation == "create":
        method, path, arguments = "POST", "/api/events", {"json": payload}
    else:
        event_id = _created_id(client.post("/api/events", headers=admin_headers, json=payload))
        event_path = f"/api/events/{event_id}"
        method, path, arguments = {
            "edit": ("PUT", event_path, {"json": {**payload, "venue": "Riverside Hall"}}),
            "add-seats": ("POST", f"{event_path}/add-seats", {"json": {"seats": 2}}),
            "delete": ("DELETE", event_path, {}),
        }[operation]

    before = _database_dump(database_path)
    with _hold_writer(database_path, monkeypatch):
        blocked = client.request(method, path, headers=admin_headers, **arguments)

    unchanged = _database_dump(database_path) == before
    assert unchanged, "The blocked admin request modified stored rows or schema"
    _assert_retryable(blocked)


@pytest.mark.parametrize("operation", ["register", "login", "logout"])
def test_auth_write_contention_preserves_accounts_and_sessions(client, database_path, monkeypatch, operation):
    credentials = {"email": "contention-account@example.com", "password": token_urlsafe(24)}
    registered = client.post("/api/auth/register", json=credentials)
    assert registered.status_code == status.HTTP_201_CREATED
    login = client.post("/api/auth/login", json=credentials)
    assert login.status_code == status.HTTP_200_OK
    active_headers = {"Authorization": f"Bearer {login.json()['access_token']}"}
    new_account = {"email": "contention-new@example.com", "password": token_urlsafe(24)}
    arguments, success_status = {
        "register": ({"json": new_account}, status.HTTP_201_CREATED),
        "login": ({"json": credentials}, status.HTTP_200_OK),
        "logout": ({"headers": active_headers}, status.HTTP_204_NO_CONTENT),
    }[operation]
    path = f"/api/auth/{operation}"
    before = _database_dump(database_path)

    with _hold_writer(database_path, monkeypatch):
        blocked = client.post(path, **arguments)

    unchanged = _database_dump(database_path) == before
    assert unchanged, "The blocked auth request modified accounts or sessions"
    assert client.get("/api/auth/me", headers=active_headers).status_code == status.HTTP_200_OK
    retry = client.post(path, **arguments)
    assert retry.status_code == success_status
    if operation == "logout":
        assert client.get("/api/auth/me", headers=active_headers).status_code == status.HTTP_401_UNAUTHORIZED
    _assert_retryable(blocked)


def test_validation_and_authorization_statuses_survive_writer_contention(
    client, event_id, admin_headers, customer_headers, database_path, monkeypatch,
):
    path = f"/api/events/{event_id}/book"
    with _hold_writer(database_path, monkeypatch):
        unauthenticated = client.post(path, json={"tickets": 1})
        forbidden = client.post(path, headers=admin_headers, json={"tickets": 1})
        invalid = client.post(path, headers=customer_headers, json={"tickets": 0})

    assert (unauthenticated.status_code, forbidden.status_code, invalid.status_code) == (
        status.HTTP_401_UNAUTHORIZED, status.HTTP_403_FORBIDDEN, status.HTTP_422_UNPROCESSABLE_CONTENT,
    )
    assert all("Retry-After" not in item.headers for item in (unauthenticated, forbidden, invalid))
    assert _order_state(database_path) == (3, [], [])


def _race_requests(path, credentials, *, payload=None):
    ready = Barrier(len(credentials))

    def submit(headers):
        with TestClient(app, headers=headers, raise_server_exceptions=False) as client:
            ready.wait(timeout=10)
            return client.post(path, json=payload)

    with ThreadPoolExecutor(max_workers=len(credentials)) as workers:
        return list(workers.map(submit, credentials))


def test_distinct_customers_compete_for_the_last_seat(client, admin_headers, customer_headers, database_path):
    event_id = _created_id(client.post("/api/events", headers=admin_headers, json=_event_payload(seats=1)))
    other = _register_and_log_in(client, "contention-other@example.com")
    responses = _race_requests(f"/api/events/{event_id}/book", [customer_headers, other], payload={"tickets": 1})

    assert sorted(response.status_code for response in responses) == [201, 409]
    accepted = next(response for response in responses if response.status_code == status.HTTP_201_CREATED)
    rejected = next(response for response in responses if response.status_code == status.HTTP_409_CONFLICT)
    booking_id = accepted.json()["id"]
    assert rejected.json()["detail"] == "Not enough seats available"
    assert "Retry-After" not in rejected.headers
    assert _order_state(database_path) == (0, [(booking_id, 1, "confirmed")], [])


def test_concurrent_cancellation_restores_seats_exactly_once(client, event_id, customer_headers, database_path):
    booking_id = _created_id(_book(client, event_id, customer_headers))
    responses = _race_requests(f"/api/bookings/{booking_id}/cancel", [customer_headers, customer_headers])

    assert sorted(response.status_code for response in responses) == [200, 409]
    assert _order_state(database_path) == (3, [(booking_id, 1, "cancelled")], [booking_id])


def test_non_contention_sqlite_error_rolls_back_cancellation(client, event_id, customer_headers, database_path):
    booking_id = _created_id(_book(client, event_id, customer_headers))
    with closing(sqlite3.connect(database_path)) as connection, connection:
        connection.execute(
            """CREATE TRIGGER fail_seat_restoration BEFORE UPDATE OF seats_available ON events
               BEGIN INSERT INTO "database is locked" VALUES (1); END"""
        )
        with pytest.raises(sqlite3.OperationalError) as error:
            connection.execute("UPDATE events SET seats_available = seats_available WHERE id = ?", (event_id,))
        assert error.value.sqlite_errorcode == sqlite3.SQLITE_ERROR
        assert "database is locked" in str(error.value)

    failed = client.post(f"/api/bookings/{booking_id}/cancel", headers=customer_headers)

    assert (failed.status_code, failed.headers.get("Retry-After")) == (status.HTTP_500_INTERNAL_SERVER_ERROR, None)
    assert "database is locked" not in failed.text
    assert _order_state(database_path) == (2, [(booking_id, 1, "confirmed")], [booking_id])


def test_failed_idempotency_write_rolls_back_booking_and_inventory(client, event_id, customer_headers, database_path):
    original_id = _created_id(_book(client, event_id, customer_headers))
    with closing(sqlite3.connect(database_path)) as connection, connection:
        connection.execute(
            """CREATE TRIGGER fail_idempotency_record BEFORE INSERT ON booking_idempotency
               BEGIN SELECT RAISE(ABORT, 'test idempotency insert failure'); END"""
        )

    failed = _book(client, event_id, customer_headers, key="late-failure")
    assert (failed.status_code, failed.headers.get("Retry-After")) == (status.HTTP_500_INTERNAL_SERVER_ERROR, None)
    assert _order_state(database_path) == (2, [(original_id, 1, "confirmed")], [original_id])

    with closing(sqlite3.connect(database_path)) as connection, connection:
        connection.execute("DROP TRIGGER fail_idempotency_record")
    retry_id = _created_id(_book(client, event_id, customer_headers, key="late-failure"))
    assert _order_state(database_path) == (
        1, [(original_id, 1, "confirmed"), (retry_id, 1, "confirmed")], [original_id, retry_id],
    )
