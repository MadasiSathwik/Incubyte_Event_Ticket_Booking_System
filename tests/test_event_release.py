import sqlite3
from contextlib import closing
from datetime import UTC, datetime, timedelta, timezone
from hashlib import sha256

import pytest
from fastapi import status
from fastapi.testclient import TestClient

from backend import main
from test_events import _register_and_log_in


NOW = datetime(2035, 5, 1, 12, tzinfo=UTC)
RELEASE_TIME = NOW + timedelta(minutes=15)
START_TIME = NOW + timedelta(minutes=40)
CUSTOMER_EMAIL = "release-customer@example.com"
DISCOVERY_ROUTES = [
    pytest.param("/api/events", {}, id="list"),
    pytest.param("/api/events/search", {"name": "evening jazz"}, id="search"),
]


@pytest.fixture
def clock(monkeypatch):
    class FixedDateTime(datetime):
        instant = NOW

        @classmethod
        def now(cls, tz=None):
            current = cls.instant.astimezone(tz)
            return current if tz is not None else current.replace(tzinfo=None)

    monkeypatch.setattr(main, "datetime", FixedDateTime)
    return FixedDateTime


@pytest.fixture
def database_path(tmp_path, monkeypatch):
    path = tmp_path / "tickets.sqlite3"
    monkeypatch.setenv("TICKETS_DB_PATH", str(path))
    return path


@pytest.fixture
def admin(database_path, clock):
    with TestClient(main.app) as client:
        client.headers.update(
            _register_and_log_in(client, "release-admin@example.com", admin_database_path=database_path)
        )
        yield client


@pytest.fixture
def customer(database_path, clock):
    with TestClient(main.app) as client:
        client.headers.update(_register_and_log_in(client, CUSTOMER_EMAIL))
        yield client


@pytest.fixture
def event_payload():
    return {
        "event_code": "RELEASE-01",
        "name": "Evening Jazz",
        "venue": "Maple Hall",
        "category": "music",
        "starts_at": START_TIME.isoformat(),
        "ticket_price": "249.50",
        "seats_available": 10,
    }


def _create_event(admin, payload):
    response = admin.post("/api/events", json=payload)
    assert response.status_code == status.HTTP_201_CREATED
    return response.json()["id"]


@pytest.fixture
def scheduled_event(admin, event_payload):
    return _create_event(admin, {**event_payload, "booking_opens_at": RELEASE_TIME.isoformat()})


def _book(customer, event_id, *, key=None):
    headers = {"Idempotency-Key": key} if key is not None else {}
    return customer.post(f"/api/events/{event_id}/book", headers=headers, json={"tickets": 2})


def _events(customer, path="/api/events", **params):
    response = customer.get(path, params=params)
    assert response.status_code == status.HTTP_200_OK
    return response.json()


def _state(database_path):
    with closing(sqlite3.connect(f"{database_path.as_uri()}?mode=ro", uri=True)) as connection:
        connection.row_factory = sqlite3.Row
        tables = {row[0] for row in connection.execute("SELECT name FROM sqlite_schema WHERE type = 'table'")}
        return {
            table: [dict(row) for row in connection.execute(f"SELECT * FROM {table} ORDER BY {order}")]
            if table in tables else []
            for table, order in (("events", "id"), ("bookings", "id"), ("booking_idempotency", "booking_id"))
        }


@pytest.mark.parametrize("release_fields", [{}, {"booking_opens_at": None}], ids=["omitted", "null"])
def test_omitted_or_null_release_allows_immediate_booking(admin, customer, event_payload, release_fields):
    event_id = _create_event(admin, {**event_payload, **release_fields})

    booked = _book(customer, event_id)

    assert booked.status_code == status.HTTP_201_CREATED
    assert _events(customer)[0]["seats_available"] == 8


def test_admin_can_create_event_with_future_release(scheduled_event, database_path):
    (event,) = _state(database_path)["events"]

    assert event["id"] == scheduled_event
    assert event.get("booking_opens_at") == RELEASE_TIME.isoformat()


@pytest.mark.parametrize(("path", "params"), DISCOVERY_ROUTES)
def test_scheduled_event_is_discoverable_with_the_existing_response(
    customer, scheduled_event, event_payload, path, params
):
    assert _events(customer, path, **params) == [{"id": scheduled_event, **event_payload}]


@pytest.mark.parametrize(("path", "params"), DISCOVERY_ROUTES)
def test_opt_in_release_details_reflect_the_server_clock(customer, scheduled_event, clock, path, params):
    (before,) = _events(customer, path, include_release="true", **params)
    clock.instant = RELEASE_TIME
    (at_release,) = _events(customer, path, include_release="true", **params)

    assert before["id"] == at_release["id"] == scheduled_event
    assert (before.get("booking_opens_at"), before.get("release_status")) == (RELEASE_TIME.isoformat(), "scheduled")
    assert (at_release.get("booking_opens_at"), at_release.get("release_status")) == (
        RELEASE_TIME.isoformat(), "released"
    )


@pytest.mark.parametrize("key", [None, "early-checkout"], ids=["keyless", "idempotent"])
def test_booking_before_release_is_rejected_without_writes(customer, scheduled_event, database_path, clock, key):
    clock.instant = RELEASE_TIME - timedelta(microseconds=1)
    before = _state(database_path)

    denied = _book(customer, scheduled_event, key=key)
    after = _state(database_path)

    assert (
        denied.status_code, denied.json().get("detail"), after["events"][0]["seats_available"],
        len(after["bookings"]), len(after["booking_idempotency"]),
    ) == (status.HTTP_409_CONFLICT, "Ticket sales have not opened yet", 10, 0, 0)
    assert after == before

    clock.instant = RELEASE_TIME
    assert _book(customer, scheduled_event, key=key).status_code == status.HTTP_201_CREATED


@pytest.mark.parametrize("instant", [RELEASE_TIME, RELEASE_TIME + timedelta(minutes=1)], ids=["exact", "after"])
def test_booking_at_or_after_release_succeeds(customer, scheduled_event, database_path, clock, instant):
    clock.instant = instant

    booked = _book(customer, scheduled_event)

    assert booked.status_code == status.HTTP_201_CREATED
    after = _state(database_path)
    assert after["events"][0]["seats_available"] == 8
    (booking,) = after["bookings"]
    assert (booking["id"], booking["event_id"], booking["tickets"], booking["status"]) == (
        booked.json()["id"], scheduled_event, 2, "confirmed"
    )


@pytest.mark.parametrize("method", ["POST", "PUT"], ids=["create", "edit"])
@pytest.mark.parametrize(
    "release_value",
    [START_TIME.isoformat(), (START_TIME + timedelta(seconds=1)).isoformat(),
     RELEASE_TIME.replace(tzinfo=None).isoformat()],
    ids=["at-start", "after-start", "naive"],
)
def test_invalid_release_time_returns_422_without_writes(admin, event_payload, database_path, method, release_value):
    path = "/api/events"
    if method == "PUT":
        event_id = _create_event(admin, {**event_payload, "booking_opens_at": RELEASE_TIME.isoformat()})
        path = f"{path}/{event_id}"
    before = _state(database_path)

    rejected = admin.request(method, path, json={
        **event_payload, "venue": "Oak Hall", "booking_opens_at": release_value,
    })

    assert (rejected.status_code, _state(database_path) == before) == (status.HTTP_422_UNPROCESSABLE_CONTENT, True)


def test_equivalent_release_offsets_are_stored_as_the_same_utc_instant(admin, event_payload, database_path):
    offset_time = RELEASE_TIME.astimezone(timezone(timedelta(hours=5, minutes=30)))
    _create_event(admin, {**event_payload, "booking_opens_at": RELEASE_TIME.isoformat()})
    _create_event(admin, {**event_payload, "event_code": "RELEASE-02", "booking_opens_at": offset_time.isoformat()})

    assert [event.get("booking_opens_at") for event in _state(database_path)["events"]] == [
        RELEASE_TIME.isoformat(), RELEASE_TIME.isoformat()
    ]


def test_edit_omitting_release_preserves_schedule(admin, scheduled_event, event_payload, database_path):
    updated = admin.put(f"/api/events/{scheduled_event}", json={**event_payload, "venue": "Oak Hall"})

    assert updated.status_code == status.HTTP_200_OK
    (event,) = _state(database_path)["events"]
    assert (event["venue"], event.get("booking_opens_at")) == ("Oak Hall", RELEASE_TIME.isoformat())


def test_admin_can_reschedule_pending_release_without_confirmed_bookings(
    admin, scheduled_event, event_payload, database_path
):
    revised_release = RELEASE_TIME + timedelta(minutes=5)
    updated = admin.put(f"/api/events/{scheduled_event}", json={
        **event_payload, "booking_opens_at": revised_release.isoformat(),
    })

    assert updated.status_code == status.HTTP_200_OK
    after = _state(database_path)
    assert after["bookings"] == []
    (event,) = after["events"]
    assert event.get("booking_opens_at") == revised_release.isoformat()


def test_edit_with_null_clears_schedule_and_allows_immediate_booking(
    admin, customer, scheduled_event, event_payload, database_path
):
    (before,) = _state(database_path)["events"]
    updated = admin.put(f"/api/events/{scheduled_event}", json={**event_payload, "booking_opens_at": None})
    (after,) = _state(database_path)["events"]
    booked = _book(customer, scheduled_event)

    assert (before.get("booking_opens_at"), updated.status_code, booked.status_code) == (
        RELEASE_TIME.isoformat(), status.HTTP_200_OK, status.HTTP_201_CREATED,
    )
    assert "booking_opens_at" in after and after["booking_opens_at"] is None


def test_admin_cannot_move_a_confirmed_event_back_to_pending(admin, customer, event_payload, database_path):
    event_id = _create_event(admin, event_payload)
    assert _book(customer, event_id, key="confirmed-checkout").status_code == status.HTTP_201_CREATED
    before = _state(database_path)

    rejected = admin.put(f"/api/events/{event_id}", json={
        **event_payload, "seats_available": 8, "venue": "Oak Hall", "booking_opens_at": RELEASE_TIME.isoformat(),
    })

    assert (rejected.status_code, _state(database_path) == before) == (status.HTTP_409_CONFLICT, True)


@pytest.mark.parametrize("method", ["POST", "PUT"], ids=["create", "edit"])
def test_only_admin_can_set_release_schedule(customer, scheduled_event, event_payload, database_path, method):
    path = "/api/events" if method == "POST" else f"/api/events/{scheduled_event}"
    before = _state(database_path)

    response = customer.request(method, path, json={
        **event_payload, "event_code": "RELEASE-DENIED", "booking_opens_at": RELEASE_TIME.isoformat(),
    })

    assert response.status_code == status.HTTP_403_FORBIDDEN
    assert _state(database_path) == before


def test_released_sold_out_event_remains_unbookable(admin, customer, event_payload, database_path, clock):
    event_id = _create_event(admin, {**event_payload, "seats_available": 0, "booking_opens_at": RELEASE_TIME.isoformat()})
    clock.instant = RELEASE_TIME + timedelta(minutes=1)
    before = _state(database_path)

    denied = _book(customer, event_id)

    assert denied.status_code == status.HTTP_409_CONFLICT
    assert denied.json()["detail"] == "Not enough seats available"
    assert _state(database_path) == before


@pytest.mark.parametrize("release_value", [None, RELEASE_TIME.isoformat()], ids=["immediate", "scheduled"])
def test_started_event_remains_unbookable(admin, customer, event_payload, database_path, clock, release_value):
    event_id = _create_event(admin, {**event_payload, "booking_opens_at": release_value})
    clock.instant = START_TIME
    before = _state(database_path)

    denied = _book(customer, event_id)

    assert denied.status_code == status.HTTP_409_CONFLICT
    assert denied.json()["detail"] == "Event has already started"
    assert _state(database_path) == before


def test_successful_scheduled_booking_replays_without_another_deduction(
    admin, customer, event_payload, database_path, clock
):
    event_id = _create_event(admin, {**event_payload, "seats_available": 2, "booking_opens_at": RELEASE_TIME.isoformat()})
    clock.instant = RELEASE_TIME
    original = _book(customer, event_id, key="released-checkout")
    assert original.status_code == status.HTTP_201_CREATED
    sold_out = _state(database_path)
    assert sold_out["events"][0]["seats_available"] == 0

    clock.instant = RELEASE_TIME + timedelta(minutes=1)
    replay = _book(customer, event_id, key="released-checkout")

    assert replay.status_code == status.HTTP_201_CREATED
    assert replay.json() == original.json()
    assert _state(database_path) == sold_out


def _seed_legacy_event(database_path, id_definition, starts_at):
    with closing(sqlite3.connect(database_path)) as connection, connection:
        connection.executescript(f"""
            CREATE TABLE events (
                id {id_definition}, event_code TEXT NOT NULL UNIQUE,
                name TEXT NOT NULL, venue TEXT NOT NULL, category TEXT NOT NULL, starts_at TEXT NOT NULL,
                ticket_price_minor_units INTEGER NOT NULL, seats_available INTEGER NOT NULL
            );
            CREATE TABLE bookings (
                id INTEGER PRIMARY KEY, user_email TEXT NOT NULL, event_id INTEGER NOT NULL,
                tickets INTEGER NOT NULL, total_price_minor_units INTEGER NOT NULL,
                booked_at TEXT NOT NULL, status TEXT NOT NULL
            );
            CREATE TABLE booking_idempotency (
                customer_email TEXT NOT NULL, key_hash TEXT NOT NULL, event_id INTEGER NOT NULL,
                tickets INTEGER NOT NULL, expected_price_minor_units INTEGER, booking_id INTEGER NOT NULL,
                PRIMARY KEY (customer_email, key_hash)
            );
        """)
        connection.execute(
            "INSERT INTO events VALUES (41, 'RELEASE-LEGACY', 'Evening Jazz', 'Maple Hall', 'music', ?, 24950, 8)",
            (starts_at,),
        )
        connection.execute(
            "INSERT INTO bookings VALUES (71, ?, 41, 2, 49900, ?, 'confirmed')", (CUSTOMER_EMAIL, NOW.isoformat())
        )
        connection.execute(
            "INSERT INTO booking_idempotency VALUES (?, ?, 41, 2, NULL, 71)",
            (CUSTOMER_EMAIL, sha256(b"legacy-checkout").hexdigest()),
        )


@pytest.mark.parametrize(
    "id_definition", ["INTEGER PRIMARY KEY", "INTEGER PRIMARY KEY AUTOINCREMENT"], ids=["rowid", "autoincrement"]
)
def test_legacy_schema_supports_scheduled_events_without_losing_existing_data(
    admin, customer, event_payload, database_path, id_definition
):
    _seed_legacy_event(database_path, id_definition, event_payload["starts_at"])
    before = _state(database_path)
    assert _events(customer) == [{**event_payload, "id": 41, "event_code": "RELEASE-LEGACY", "seats_available": 8}]
    (legacy_release_before,) = _events(customer, include_release="true")

    new_id = _create_event(admin, {**event_payload, "booking_opens_at": RELEASE_TIME.isoformat()})
    assert new_id > 41
    duplicate = admin.post("/api/events", json={**event_payload, "event_code": "RELEASE-LEGACY"})
    assert duplicate.status_code == status.HTTP_409_CONFLICT
    replay = _book(customer, 41, key="legacy-checkout")
    assert replay.status_code == status.HTTP_201_CREATED
    assert replay.json() == {"id": 71}

    after = _state(database_path)
    legacy, scheduled = after["events"]
    assert {column: legacy[column] for column in before["events"][0]} == before["events"][0]
    assert after["bookings"] == before["bookings"]
    assert after["booking_idempotency"] == before["booking_idempotency"]
    with closing(sqlite3.connect(f"{database_path.as_uri()}?mode=ro", uri=True)) as connection:
        (definition,) = connection.execute("SELECT sql FROM sqlite_schema WHERE name = 'events'").fetchone()
    assert "AUTOINCREMENT" in definition.upper()
    assert (scheduled["id"], scheduled.get("booking_opens_at")) == (new_id, RELEASE_TIME.isoformat())
    legacy_release_after = next(event for event in _events(customer, include_release="true") if event["id"] == 41)
    for details in (legacy_release_before, legacy_release_after):
        assert "booking_opens_at" in details and details["booking_opens_at"] is None
        assert details["release_status"] == "released"
