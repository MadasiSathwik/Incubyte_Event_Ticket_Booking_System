import sqlite3
from contextlib import closing
from datetime import timedelta

import pytest
from fastapi import status
from fastapi.testclient import TestClient

from backend.main import app
from test_event_release import NOW, RELEASE_TIME, START_TIME, clock
from test_events import _register_and_log_in


CUSTOMER_EMAIL = "wallet-customer@example.com"
HISTORY_PATH = "/api/bookings/me"
EXPANDED_PATH = f"{HISTORY_PATH}?include_event=true"


@pytest.fixture
def database_path(tmp_path, monkeypatch):
    path = tmp_path / "tickets.sqlite3"
    monkeypatch.setenv("TICKETS_DB_PATH", str(path))
    return path


@pytest.fixture
def admin(database_path, clock):
    with TestClient(app) as client:
        client.headers.update(
            _register_and_log_in(client, "wallet-admin@example.com", admin_database_path=database_path)
        )
        yield client


@pytest.fixture
def customer(database_path, clock):
    with TestClient(app) as client:
        client.headers.update(_register_and_log_in(client, CUSTOMER_EMAIL))
        yield client


def _event_payload(event_code="WALLET-JAZZ", **overrides):
    return {
        "event_code": event_code,
        "name": "Evening Jazz",
        "category": "music",
        "venue": "Maple Hall",
        "starts_at": START_TIME.isoformat(),
        "ticket_price": "249.50",
        "seats_available": 10,
        **overrides,
    }


def _created_id(response):
    assert response.status_code == status.HTTP_201_CREATED
    return response.json()["id"]


def _create_event(admin, payload):
    return _created_id(admin.post("/api/events", json=payload))


def _book(customer, event_id, *, tickets=2, key=None):
    headers = {"Idempotency-Key": key} if key is not None else {}
    return customer.post(f"/api/events/{event_id}/book", headers=headers, json={"tickets": tickets})


def _history(customer, path=EXPANDED_PATH):
    response = customer.get(path)
    assert response.status_code == status.HTTP_200_OK
    return response.json()


def _basic_booking(booking_id, event_id, *, tickets=2, total_price="499.00", booking_status="confirmed"):
    return {
        "id": booking_id,
        "event_id": event_id,
        "tickets": tickets,
        "total_price": total_price,
        "booked_at": NOW.isoformat(),
        "status": booking_status,
    }


def _event_details(event):
    return {
        "event_code": event["event_code"],
        "event_name": event["name"],
        "category": event["category"],
        "venue": event["venue"],
        "starts_at": event["starts_at"],
    }


@pytest.mark.parametrize(
    ("price", "tickets", "total_price"),
    [pytest.param("249.50", 3, "748.50", id="multi-ticket"), pytest.param("0.00", 2, "0.00", id="free")],
)
def test_expanded_confirmed_booking_has_details_and_stored_total(admin, customer, price, tickets, total_price):
    event = _event_payload(ticket_price=price)
    event_id = _create_event(admin, event)
    booking_id = _created_id(_book(customer, event_id, tickets=tickets))

    (booking,) = _history(customer)

    assert booking == {
        **_basic_booking(booking_id, event_id, tickets=tickets, total_price=total_price),
        **_event_details(event),
        "can_cancel": True,
    }


def test_cancelled_booking_retains_event_details_and_original_total(admin, customer):
    event = _event_payload()
    event_id = _create_event(admin, event)
    booking_id = _created_id(_book(customer, event_id))
    cancel_path = f"/api/bookings/{booking_id}/cancel"
    assert customer.post(cancel_path).status_code == status.HTTP_200_OK
    repriced = admin.put(f"/api/events/{event_id}", json={**event, "ticket_price": "399.00"})
    assert repriced.status_code == status.HTTP_200_OK
    repeated = customer.post(cancel_path)
    assert repeated.status_code == status.HTTP_409_CONFLICT
    assert repeated.json()["detail"] == "Booking is already cancelled"

    (booking,) = _history(customer)

    assert booking == {
        **_basic_booking(booking_id, event_id, booking_status="cancelled"),
        **_event_details(event),
        "can_cancel": False,
    }


def test_each_booking_contains_details_for_its_own_event(admin, customer):
    jazz = _event_payload()
    tech = _event_payload(
        "WALLET-TECH", name="Tech Meetup", category="conference", venue="Oak Hall",
        starts_at=(START_TIME + timedelta(minutes=5)).isoformat(), ticket_price="150.00",
    )
    jazz_id = _create_event(admin, jazz)
    tech_id = _create_event(admin, tech)
    jazz_booking_id = _created_id(_book(customer, jazz_id))
    tech_booking_id = _created_id(_book(customer, tech_id, tickets=3))

    records = {record["id"]: record for record in _history(customer)}

    assert records == {
        jazz_booking_id: {**_basic_booking(jazz_booking_id, jazz_id), **_event_details(jazz), "can_cancel": True},
        tech_booking_id: {
            **_basic_booking(tech_booking_id, tech_id, tickets=3, total_price="450.00"),
            **_event_details(tech),
            "can_cancel": True,
        },
    }


def test_expanded_history_is_customer_scoped_and_excludes_secrets(admin, customer, database_path):
    customer_event_id = _create_event(admin, _event_payload())
    other_event_id = _create_event(admin, _event_payload("WALLET-OTHER", name="Other Customer Festival"))
    own_key, other_key = "wallet-own-checkout", "wallet-other-checkout"
    own_booking_id = _created_id(_book(customer, customer_event_id, key=own_key))
    with TestClient(app) as other:
        other.headers.update(_register_and_log_in(other, "wallet-other@example.com"))
        other_booking_id = _created_id(_book(other, other_event_id, key=other_key))
        other_token = other.headers["Authorization"].removeprefix("Bearer ")
        other_history = other.get(EXPANDED_PATH)

    own_history = customer.get(EXPANDED_PATH)
    assert own_history.status_code == other_history.status_code == status.HTTP_200_OK
    assert [(row["id"], row["event_id"]) for row in own_history.json()] == [(own_booking_id, customer_event_id)]
    assert [(row["id"], row["event_id"]) for row in other_history.json()] == [(other_booking_id, other_event_id)]
    contains_unrelated_event = "Other Customer Festival" in own_history.text
    assert not contains_unrelated_event, "Customer history exposed another customer's event details"
    with closing(sqlite3.connect(f"{database_path.as_uri()}?mode=ro", uri=True)) as connection:
        users = connection.execute("SELECT email, password_hash FROM users").fetchall()
        session_hashes = connection.execute("SELECT token_hash FROM sessions").fetchall()
        key_hashes = connection.execute("SELECT key_hash FROM booking_idempotency").fetchall()
    private_values = [
        *(value for row in users + session_hashes + key_hashes for value in row),
        customer.headers["Authorization"].removeprefix("Bearer "),
        admin.headers["Authorization"].removeprefix("Bearer "),
        other_token, own_key, other_key,
        "customer_email", "user_email", "password_hash", "token_hash", "access_token", "idempotency_key", "key_hash",
    ]
    contains_private_data = any(value in body for body in (own_history.text, other_history.text) for value in private_values)
    assert not contains_private_data, "Customer history exposed account, session or idempotency information"


def test_admin_cannot_access_expanded_customer_history(admin):
    assert admin.get(EXPANDED_PATH).status_code == status.HTTP_403_FORBIDDEN


@pytest.mark.parametrize("token", [None, "invalid-booking-wallet-session"], ids=["missing", "invalid"])
def test_expanded_history_requires_a_valid_bearer_session(database_path, token):
    headers = {"Authorization": f"Bearer {token}"} if token is not None else {}
    with TestClient(app) as client:
        denied = client.get(EXPANDED_PATH, headers=headers)

    assert denied.status_code == status.HTTP_401_UNAUTHORIZED
    assert denied.headers["WWW-Authenticate"] == "Bearer"


def test_expanded_history_rejects_an_expired_session(customer, clock):
    clock.instant = NOW + timedelta(hours=1)

    denied = customer.get(EXPANDED_PATH)

    assert denied.status_code == status.HTTP_401_UNAUTHORIZED
    assert denied.headers["WWW-Authenticate"] == "Bearer"


def test_expanded_history_is_empty_without_bookings(customer):
    assert _history(customer) == []


@pytest.mark.parametrize(
    ("instant", "can_cancel", "cancel_status"),
    [
        pytest.param(START_TIME - timedelta(microseconds=1), True, status.HTTP_200_OK, id="before-start"),
        pytest.param(START_TIME, False, status.HTTP_409_CONFLICT, id="at-start"),
        pytest.param(START_TIME + timedelta(microseconds=1), False, status.HTTP_409_CONFLICT, id="after-start"),
    ],
)
def test_cancellation_eligibility_agrees_with_endpoint_at_start_boundary(
    admin, customer, clock, instant, can_cancel, cancel_status
):
    event_id = _create_event(admin, _event_payload())
    booking_id = _created_id(_book(customer, event_id))
    clock.instant = instant

    (booking,) = _history(customer)
    cancellation = customer.post(f"/api/bookings/{booking_id}/cancel")

    assert (booking["id"], booking["status"]) == (booking_id, "confirmed")
    assert (booking.get("can_cancel"), cancellation.status_code) == (can_cancel, cancel_status)
    if not can_cancel:
        assert cancellation.json()["detail"] == "Event has already started"


def test_expanded_history_reflects_event_edits_but_keeps_original_total(admin, customer, clock):
    event = _event_payload()
    event_id = _create_event(admin, event)
    booking_id = _created_id(_book(customer, event_id))
    revised = {
        **event,
        "name": "Evening Jazz Encore",
        "venue": "Oak Hall",
        "starts_at": (START_TIME + timedelta(minutes=5)).isoformat(),
        "ticket_price": "399.00",
        "seats_available": 8,
    }
    assert admin.put(f"/api/events/{event_id}", json=revised).status_code == status.HTTP_200_OK
    clock.instant = START_TIME

    (booking,) = _history(customer)

    assert booking["total_price"] == "499.00"
    assert booking == {**_basic_booking(booking_id, event_id), **_event_details(revised), "can_cancel": True}


@pytest.mark.parametrize("path", [HISTORY_PATH, EXPANDED_PATH], ids=["default", "expanded"])
def test_customer_history_sorts_newest_first_then_descending_id(admin, customer, clock, path):
    event_id = _create_event(admin, _event_payload())
    newest_time = NOW + timedelta(minutes=1)
    clock.instant = newest_time
    newest_id = _created_id(_book(customer, event_id))
    # Give the smallest ID the latest timestamp to test both ordering rules independently.
    clock.instant = NOW
    lower_tied_id = _created_id(_book(customer, event_id))
    higher_tied_id = _created_id(_book(customer, event_id))

    history = _history(customer, path)

    assert [(row["id"], row["booked_at"]) for row in history] == [
        (newest_id, newest_time.isoformat()), (higher_tied_id, NOW.isoformat()), (lower_tied_id, NOW.isoformat())
    ]


@pytest.mark.parametrize("populated", [False, True], ids=["empty", "populated"])
@pytest.mark.parametrize(
    "path", [HISTORY_PATH, EXPANDED_PATH, "/api/admin/bookings"], ids=["customer-default", "customer-expanded", "admin"]
)
def test_booking_history_responses_disallow_caching(admin, customer, path, populated):
    if populated:
        event_id = _create_event(admin, _event_payload())
        _created_id(_book(customer, event_id))
    client = admin if path == "/api/admin/bookings" else customer

    response = client.get(path)

    assert response.status_code == status.HTTP_200_OK
    cache_control = response.headers.get("Cache-Control", "")
    assert "no-store" in {directive.strip().lower() for directive in cache_control.split(",") if directive.strip()}


@pytest.mark.parametrize("path", [HISTORY_PATH, f"{HISTORY_PATH}?include_event=false"], ids=["omitted", "false"])
def test_default_customer_history_keeps_exact_existing_response(admin, customer, path):
    event_id = _create_event(admin, _event_payload())
    booking_id = _created_id(_book(customer, event_id))

    assert _history(customer, path) == [_basic_booking(booking_id, event_id)]


def test_scheduled_release_and_idempotent_booking_work_with_expanded_history(admin, customer, clock):
    event_id = _create_event(admin, _event_payload(booking_opens_at=RELEASE_TIME.isoformat()))
    key = "wallet-scheduled-checkout"
    clock.instant = RELEASE_TIME - timedelta(microseconds=1)
    early = _book(customer, event_id, key=key)
    assert early.status_code == status.HTTP_409_CONFLICT
    assert early.json()["detail"] == "Ticket sales have not opened yet"
    assert _history(customer) == []

    clock.instant = RELEASE_TIME
    original = _book(customer, event_id, key=key)
    original_id = _created_id(original)
    replay = _book(customer, event_id, key=key)
    assert replay.status_code == status.HTTP_201_CREATED
    assert replay.json() == original.json()

    (booking,) = _history(customer)
    assert (booking["id"], booking["total_price"], booking["booked_at"]) == (original_id, "499.00", RELEASE_TIME.isoformat())
    events = customer.get("/api/events?include_release=true")
    assert events.status_code == status.HTTP_200_OK
    (event,) = events.json()
    assert (event["id"], event["seats_available"], event["release_status"]) == (event_id, 8, "released")
