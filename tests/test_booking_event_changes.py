import sqlite3
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from datetime import datetime, timedelta, timezone
from threading import Event

import pytest
from fastapi import status
from fastapi.testclient import TestClient

from backend.main import app
from test_event_release import (
    NOW,
    RELEASE_TIME,
    START_TIME,
    _create_event,
    _events,
    _seed_legacy_event,
    _state,
    admin,
    clock,
    customer,
    database_path,
)


ORIGINAL_VENUE = "Gachibowli Stadium, Hyderabad"
REVISED_VENUE = "Kanteerava Stadium, Bengaluru"
REVISED_START = (START_TIME + timedelta(days=1)).isoformat()
DETAILS_CONFLICT = {"detail": "Event details have changed"}
KEY_CONFLICT = {"detail": "Idempotency-Key was already used for a different booking request"}


@pytest.fixture
def event_payload():
    return {
        "event_code": "BOOKING-EVENT-CHANGES",
        "name": "Evening Jazz",
        "venue": ORIGINAL_VENUE,
        "category": "music",
        "starts_at": START_TIME.isoformat(),
        "ticket_price": "1499.00",
        "seats_available": 10,
    }


@pytest.fixture
def offer(admin, customer, event_payload):
    event_id = _create_event(admin, event_payload)
    (event,) = _events(customer)
    assert event["id"] == event_id
    return event


def _expectations(event):
    return {
        "expected_ticket_price": event["ticket_price"],
        "expected_venue": event["venue"],
        "expected_starts_at": event["starts_at"],
    }


def _book(client, event_id, expectations, *, key="event-offer", tickets=2):
    headers = {"Idempotency-Key": key} if key is not None else {}
    return client.post(f"/api/events/{event_id}/book", json={"tickets": tickets, **expectations}, headers=headers)


def _edit(admin, event, **changes):
    payload = {field: value for field, value in event.items() if field != "id"}
    response = admin.put(f"/api/events/{event['id']}", json={**payload, **changes})
    assert response.status_code == status.HTTP_200_OK


def _booking_state(database_path):
    state = _state(database_path)
    (event,) = state["events"]
    bookings = [
        (row["id"], row["event_id"], row["tickets"], row["total_price_minor_units"], row["status"])
        for row in state["bookings"]
    ]
    return event["seats_available"], bookings, [row["booking_id"] for row in state["booking_idempotency"]]


def _created_id(response):
    assert response.status_code == status.HTTP_201_CREATED
    return response.json()["id"]


def _equivalent_offset(instant):
    return datetime.fromisoformat(instant).astimezone(timezone(timedelta(hours=5, minutes=30))).isoformat()


@pytest.mark.parametrize("variant", ["both", "venue-only", "start-only", "equivalent-offset"])
def test_matching_event_expectations_allow_booking(customer, offer, database_path, variant):
    expectations = _expectations(offer)
    if variant == "venue-only":
        del expectations["expected_starts_at"]
    elif variant == "start-only":
        del expectations["expected_venue"]
    elif variant == "equivalent-offset":
        expectations["expected_starts_at"] = _equivalent_offset(offer["starts_at"])

    booking_id = _created_id(_book(customer, offer["id"], expectations))

    assert _booking_state(database_path) == (
        8, [(booking_id, offer["id"], 2, 299800, "confirmed")], [booking_id],
    )


@pytest.mark.parametrize(
    ("changes", "omitted_expectation"),
    [
        pytest.param({"venue": REVISED_VENUE}, None, id="venue"),
        pytest.param({"starts_at": REVISED_START}, None, id="start"),
        pytest.param({"venue": REVISED_VENUE, "starts_at": REVISED_START}, None, id="both"),
        pytest.param({"venue": REVISED_VENUE}, "expected_starts_at", id="venue-only-expectation"),
        pytest.param({"starts_at": REVISED_START}, "expected_venue", id="start-only-expectation"),
    ],
)
def test_stale_event_details_are_rejected_until_customer_submits_the_revision(
    admin, customer, offer, database_path, changes, omitted_expectation,
):
    expectations = _expectations(offer)
    if omitted_expectation:
        del expectations[omitted_expectation]
    _edit(admin, offer, **changes)
    (revised,) = _events(customer)
    assert revised["ticket_price"] == offer["ticket_price"]

    rejected = _book(customer, offer["id"], expectations)

    assert (rejected.status_code, _booking_state(database_path)) == (
        status.HTTP_409_CONFLICT, (10, [], []),
    )
    assert rejected.json() == DETAILS_CONFLICT
    accepted = _book(customer, offer["id"], _expectations(revised), key="revised-offer")
    booking_id = _created_id(accepted)
    assert _booking_state(database_path) == (
        8, [(booking_id, offer["id"], 2, 299800, "confirmed")], [booking_id],
    )


@pytest.mark.parametrize(
    ("field", "invalid_value"),
    [
        pytest.param("expected_starts_at", START_TIME.replace(tzinfo=None).isoformat(), id="naive-start"),
        pytest.param("expected_starts_at", "not-a-timestamp", id="invalid-start"),
        pytest.param("expected_venue", "", id="empty-venue"),
        pytest.param("expected_venue", " \t\n", id="blank-venue"),
        pytest.param("expected_venue", "V" * 201, id="overlong-venue"),
        pytest.param("expected_venue", 42, id="non-string-venue"),
    ],
)
def test_invalid_event_expectations_return_validation_errors_without_writes(
    customer, offer, database_path, field, invalid_value,
):
    rejected = _book(customer, offer["id"], {**_expectations(offer), field: invalid_value})

    assert (rejected.status_code, _booking_state(database_path)) == (
        status.HTTP_422_UNPROCESSABLE_CONTENT, (10, [], []),
    )
    assert any(error["loc"] == ["body", field] for error in rejected.json()["detail"])


@pytest.mark.parametrize("price_only", [False, True], ids=["tickets-only", "price-only"])
def test_legacy_requests_can_book_an_edited_event(admin, customer, offer, database_path, price_only):
    _edit(admin, offer, venue=REVISED_VENUE, starts_at=REVISED_START)
    expectations = {"expected_ticket_price": offer["ticket_price"]} if price_only else {}

    booking_id = _created_id(_book(customer, offer["id"], expectations))

    assert _booking_state(database_path) == (
        8, [(booking_id, offer["id"], 2, 299800, "confirmed")], [booking_id],
    )


def test_matching_event_details_do_not_bypass_price_protection(admin, customer, offer, database_path):
    _edit(admin, offer, ticket_price="1599.00")

    rejected = _book(customer, offer["id"], _expectations(offer))

    assert (rejected.status_code, rejected.json(), _booking_state(database_path)) == (
        status.HTTP_409_CONFLICT, {"detail": "Ticket price has changed"}, (10, [], []),
    )


@pytest.mark.parametrize("inventory_change", ["purchase", "addition"])
def test_inventory_only_changes_allow_booking_at_the_displayed_terms(
    admin, customer, offer, database_path, inventory_change,
):
    event_id = offer["id"]
    if inventory_change == "purchase":
        _created_id(_book(customer, event_id, {}, key=None, tickets=1))
    else:
        added = admin.post(f"/api/events/{event_id}/add-seats", json={"seats": 3})
        assert added.status_code == status.HTTP_200_OK
    before_seats, before_bookings, before_keys = _booking_state(database_path)

    booking_id = _created_id(_book(customer, event_id, _expectations(offer)))

    assert _booking_state(database_path) == (
        before_seats - 2, [*before_bookings, (booking_id, event_id, 2, 299800, "confirmed")],
        [*before_keys, booking_id],
    )


@pytest.mark.parametrize("equivalent_offset", [False, True], ids=["exact", "equivalent-offset"])
def test_successful_booking_replays_after_admin_edits_without_changing_history(
    admin, customer, offer, database_path, equivalent_offset,
):
    event_id = offer["id"]
    expectations = _expectations(offer)
    original_id = _created_id(_book(customer, event_id, expectations))
    before = _booking_state(database_path)
    _edit(admin, offer, venue=REVISED_VENUE, starts_at=REVISED_START, ticket_price="1599.00", seats_available=8)
    if equivalent_offset:
        expectations["expected_starts_at"] = _equivalent_offset(offer["starts_at"])

    replay = _book(customer, event_id, expectations)

    assert _created_id(replay) == original_id
    assert _booking_state(database_path) == before
    history = customer.get("/api/bookings/me", params={"include_event": "true"})
    assert history.status_code == status.HTTP_200_OK
    (booking,) = history.json()
    assert (booking["id"], booking["event_id"], booking["total_price"], booking["venue"], booking["starts_at"]) == (
        original_id, event_id, "2998.00", REVISED_VENUE, REVISED_START,
    )


@pytest.mark.parametrize("changes", [{"venue": REVISED_VENUE}, {"starts_at": REVISED_START}], ids=["venue", "start"])
def test_same_key_cannot_be_reused_for_changed_event_expectations(admin, customer, offer, database_path, changes):
    event_id = offer["id"]
    original = _book(customer, event_id, _expectations(offer))
    _created_id(original)
    before = _booking_state(database_path)
    _edit(admin, offer, seats_available=8, **changes)
    (revised,) = _events(customer)

    rejected = _book(customer, event_id, _expectations(revised))

    assert (rejected.status_code, rejected.json(), _booking_state(database_path)) == (
        status.HTTP_409_CONFLICT, KEY_CONFLICT, before,
    )


def test_legacy_idempotency_record_replays_only_the_original_request(customer, database_path):
    _seed_legacy_event(database_path, "INTEGER PRIMARY KEY AUTOINCREMENT", START_TIME.isoformat())
    (event,) = _events(customer)
    before = _booking_state(database_path)

    original = _book(customer, event["id"], {}, key="legacy-checkout")
    assert _created_id(original) == 71
    assert _booking_state(database_path) == before
    supplied_details = {"expected_venue": event["venue"], "expected_starts_at": event["starts_at"]}
    changed_intent = _book(customer, event["id"], supplied_details, key="legacy-checkout")

    assert (changed_intent.status_code, changed_intent.json(), _booking_state(database_path)) == (
        status.HTTP_409_CONFLICT, KEY_CONFLICT, before,
    )


@pytest.mark.parametrize(
    ("changes", "instant", "detail"),
    [
        pytest.param({"booking_opens_at": RELEASE_TIME.isoformat()}, NOW, "Ticket sales have not opened yet", id="scheduled"),
        pytest.param({"seats_available": 0}, NOW, "Not enough seats available", id="sold-out"),
        pytest.param({}, START_TIME, "Event has already started", id="started"),
    ],
)
def test_matching_expectations_do_not_bypass_booking_protections(
    admin, customer, event_payload, database_path, clock, changes, instant, detail,
):
    event_id = _create_event(admin, {**event_payload, **changes})
    (viewed,) = _events(customer)
    before = _booking_state(database_path)
    clock.instant = instant

    rejected = _book(customer, event_id, _expectations(viewed))

    assert (rejected.status_code, rejected.json(), _booking_state(database_path)) == (
        status.HTTP_409_CONFLICT, {"detail": detail}, before,
    )


def test_booking_with_event_expectations_still_requires_a_customer(admin, offer, database_path):
    expectations = _expectations(offer)
    with TestClient(app) as anonymous:
        unauthorized = _book(anonymous, offer["id"], expectations)
    forbidden = _book(admin, offer["id"], expectations)

    assert (unauthorized.status_code, forbidden.status_code, _booking_state(database_path)) == (
        status.HTTP_401_UNAUTHORIZED, status.HTTP_403_FORBIDDEN, (10, [], []),
    )


def test_booking_checks_event_details_after_waiting_for_the_write_lock(customer, offer, database_path, monkeypatch):
    write_attempted = Event()
    connect = sqlite3.connect

    def observe_statement(sql):
        if sql.strip().upper() == "BEGIN IMMEDIATE":
            write_attempted.set()

    def connect_observed(*args, **kwargs):
        connection = connect(*args, **kwargs)
        connection.set_trace_callback(observe_statement)
        return connection

    with ThreadPoolExecutor(max_workers=1) as workers, closing(connect(database_path)) as editor:
        editor.execute("BEGIN IMMEDIATE")
        try:
            editor.execute("UPDATE events SET venue = ? WHERE id = ?", (REVISED_VENUE, offer["id"]))
            with monkeypatch.context() as patch:
                patch.setattr(sqlite3, "connect", connect_observed)
                pending = workers.submit(_book, customer, offer["id"], _expectations(offer))
                assert write_attempted.wait(timeout=10), "Booking did not attempt to acquire the write lock"
                editor.commit()
                rejected = pending.result(timeout=10)
        finally:
            editor.rollback()

    assert (rejected.status_code, _booking_state(database_path)) == (
        status.HTTP_409_CONFLICT, (10, [], []),
    )
    assert rejected.json() == DETAILS_CONFLICT
