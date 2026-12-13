import os
import re
import sqlite3
import subprocess
import sys
from collections import Counter
from contextlib import closing
from datetime import datetime, timedelta
from decimal import Decimal
from pathlib import Path

import pytest
from fastapi import status
from fastapi.testclient import TestClient

from backend.main import app
from test_event_release import NOW, START_TIME, clock
from test_events import _register_and_log_in


ROOT = Path(__file__).resolve().parents[1]
SQLITE_MAX_INTEGER = 2**63 - 1
LIMITED_SEATS = 10
EXISTING_BOOKING_KEY = "existing-music-checkout"
CATEGORIES = {"concert", "music", "comedy", "theater", "tech", "sports"}
CITIES = {"hyderabad", "bengaluru", "chennai", "pune", "mumbai", "warangal"}
TABLE_ORDER = {
    "events": "id",
    "users": "email",
    "sessions": "token_hash",
    "bookings": "id",
    "booking_idempotency": "customer_email, key_hash",
    "sqlite_sequence": "name",
}

CLOCKED_COMMAND = """
import datetime
import runpy
import sys

from backend import main

instant = datetime.datetime.fromisoformat(sys.argv.pop(1))

class FixedDateTime(datetime.datetime):
    @classmethod
    def now(cls, tz=None):
        current = instant.astimezone(tz)
        return current if tz is not None else current.replace(tzinfo=None)

datetime.datetime = FixedDateTime
main.datetime = FixedDateTime
runpy.run_module("backend.seed_demo", run_name="__main__", alter_sys=True)
"""


@pytest.fixture
def database_path(tmp_path, monkeypatch):
    path = tmp_path / "tickets.sqlite3"
    monkeypatch.setenv("TICKETS_DB_PATH", str(path))
    return path


def _run_python(database_path, *arguments):
    return subprocess.run(
        [sys.executable, *arguments], cwd=ROOT,
        env=dict(os.environ, TICKETS_DB_PATH=str(database_path), PYTHONDONTWRITEBYTECODE="1", PYTHONIOENCODING="utf-8"),
        stdin=subprocess.DEVNULL, capture_output=True, encoding="utf-8", timeout=30,
    )


def _run_seed(database_path, *, now=NOW):
    return _run_python(database_path, "-c", CLOCKED_COMMAND, now.isoformat())


def _assert_command_succeeded(result):
    missing = any(
        message in result.stderr
        for message in ("No module named backend.seed_demo", "No module named 'backend.seed_demo'")
    )
    diagnostic = "No module named backend.seed_demo" if missing else f"exit status {result.returncode}"
    assert result.returncode == 0, f"Expected Python command to succeed ({diagnostic})"


def _snapshot(database_path):
    if not database_path.is_file():
        return {table: [] for table in TABLE_ORDER}
    with closing(sqlite3.connect(f"{database_path.as_uri()}?mode=ro", uri=True)) as connection:
        connection.row_factory = sqlite3.Row
        tables = {row[0] for row in connection.execute("SELECT name FROM sqlite_schema WHERE type = 'table'")}
        return {
            table: [dict(row) for row in connection.execute(f"SELECT * FROM {table} ORDER BY {order}")]
            if table in tables else []
            for table, order in TABLE_ORDER.items()
        }


def _utc_timestamp(value):
    assert isinstance(value, str)
    timestamp = datetime.fromisoformat(value)
    assert timestamp.utcoffset() == timedelta(0)
    return timestamp


def _release_group(event):
    opens_at = event["booking_opens_at"]
    if opens_at is not None and _utc_timestamp(opens_at) > NOW:
        return "scheduled"
    if event["seats_available"] == 0:
        return "sold-out"
    if event["seats_available"] <= LIMITED_SEATS:
        return "limited"
    return "normal"


def _seeded_events(database_path):
    _assert_command_succeeded(_run_seed(database_path))
    return _snapshot(database_path)["events"]


@pytest.fixture
def customer(database_path, clock):
    with TestClient(app) as client:
        client.headers.update(_register_and_log_in(client, "seed-customer@example.com"))
        yield client


@pytest.fixture
def existing_booking(database_path, customer):
    with TestClient(app) as admin:
        admin.headers.update(_register_and_log_in(admin, "seed-admin@example.com", admin_database_path=database_path))
        created = admin.post("/api/events", json={
            "event_code": "MUSIC001", "name": "Local Acoustic Evening", "venue": "Independent Hall, Pune",
            "category": "Music", "starts_at": START_TIME.isoformat(), "ticket_price": "250.00", "seats_available": 10,
        })
        assert created.status_code == status.HTTP_201_CREATED
    event_id = created.json()["id"]

    booked = customer.post(f"/api/events/{event_id}/book", headers={"Idempotency-Key": EXISTING_BOOKING_KEY},
                           json={"tickets": 2})
    assert booked.status_code == status.HTTP_201_CREATED
    cancelled = customer.post(f"/api/events/{event_id}/book", headers={"Idempotency-Key": "existing-cancelled-checkout"},
                              json={"tickets": 1})
    assert cancelled.status_code == status.HTTP_201_CREATED
    assert customer.post(f"/api/bookings/{cancelled.json()['id']}/cancel").status_code == status.HTTP_200_OK
    return event_id, booked.json()["id"]


def test_module_command_seeds_exactly_eighteen_events_without_accounts_or_sales(database_path):
    result = _run_python(database_path, "-m", "backend.seed_demo")

    _assert_command_succeeded(result)
    state = _snapshot(database_path)
    assert len(state["events"]) == 18
    assert all(event["event_code"].startswith("DEMO-") for event in state["events"])
    for table in ("users", "sessions", "bookings", "booking_idempotency"):
        populated = bool(state[table])
        assert not populated, f"The event catalogue must not create rows in {table}"


def test_rerun_preserves_seeded_rows_and_existing_edits(database_path):
    seeded_events = _seeded_events(database_path)
    assert len(seeded_events) == 18
    first_event = seeded_events[0]
    with closing(sqlite3.connect(database_path)) as connection, connection:
        connection.execute(
            "UPDATE events SET name = ?, venue = ? WHERE id = ?",
            ("Community Organiser Edition", "Locally Updated Venue", first_event["id"]),
        )
    before = _snapshot(database_path)["events"]

    _assert_command_succeeded(_run_seed(database_path, now=NOW + timedelta(days=28)))

    assert _snapshot(database_path)["events"] == before


def test_demo_catalogue_has_valid_events_categories_cities_and_price_points(database_path):
    seeded_events = _seeded_events(database_path)
    codes = [event["event_code"] for event in seeded_events]
    assert len(codes) == len(set(codes)) == 18
    assert all(code.startswith("DEMO-") and len("DEMO-") < len(code) <= 50 for code in codes)
    assert CATEGORIES <= {event["category"].casefold() for event in seeded_events}
    venues = [event["venue"].casefold() for event in seeded_events]
    assert len(set(venues)) >= len(CITIES)
    assert {city for city in CITIES if any(city in venue and venue.strip() != city for venue in venues)} == CITIES

    starts = []
    prices = set()
    for event in seeded_events:
        for field, limit in (("name", 200), ("venue", 200), ("category", 100)):
            value = event[field]
            assert 1 <= len(value) <= limit and value.strip()
        assert re.fullmatch(r"(?:demo )?event(?:\s+\d+)?", event["name"].strip(), re.IGNORECASE) is None
        start = _utc_timestamp(event["starts_at"])
        assert NOW < start <= NOW + timedelta(days=365)
        starts.append(start.date())
        if event["booking_opens_at"] is not None:
            assert _utc_timestamp(event["booking_opens_at"]) < start
        price, seats = event["ticket_price_minor_units"], event["seats_available"]
        assert type(price) is int and 0 <= price <= SQLITE_MAX_INTEGER
        assert type(seats) is int and 0 <= seats <= SQLITE_MAX_INTEGER
        prices.add(price)
    assert len(set(starts)) > 1
    assert 0 in prices and len(prices - {0}) >= 2


def test_catalogue_has_expected_release_and_inventory_distribution(database_path):
    seeded_events = _seeded_events(database_path)
    assert Counter(_release_group(event) for event in seeded_events) == {
        "normal": 10, "scheduled": 4, "limited": 2, "sold-out": 2,
    }


def test_fresh_catalogues_keep_stable_codes_and_shift_dates_with_utc_clock(tmp_path, database_path):
    seeded_events = _seeded_events(database_path)
    shift = timedelta(days=28)
    later_path = tmp_path / "later.sqlite3"
    _assert_command_succeeded(_run_seed(later_path, now=NOW + shift))
    first = {event["event_code"]: event for event in seeded_events}
    later = {event["event_code"]: event for event in _snapshot(later_path)["events"]}

    assert first.keys() == later.keys()
    for code, original in first.items():
        assert _utc_timestamp(later[code]["starts_at"]) == _utc_timestamp(original["starts_at"]) + shift
        if _release_group(original) == "scheduled":
            assert _utc_timestamp(later[code]["booking_opens_at"]) == _utc_timestamp(original["booking_opens_at"]) + shift


def test_seed_preserves_music001_accounts_sessions_and_booking_history(database_path, customer, existing_booking):
    event_id, booking_id = existing_booking
    before = _snapshot(database_path)
    history_path = "/api/bookings/me?include_event=true"
    original_history = customer.get(history_path)
    assert original_history.status_code == status.HTTP_200_OK
    assert {record["status"] for record in original_history.json()} == {"confirmed", "cancelled"}

    _assert_command_succeeded(_run_seed(database_path))

    after = _snapshot(database_path)
    assert len(after["events"]) == 19
    assert [event for event in after["events"] if event["id"] == event_id] == before["events"]
    for table in ("users", "sessions", "bookings", "booking_idempotency"):
        unchanged = after[table] == before[table]
        assert unchanged, f"Seeding changed existing {table} rows"
    current_history = customer.get(history_path)
    assert current_history.status_code == status.HTTP_200_OK
    assert current_history.json() == original_history.json()
    replay = customer.post(f"/api/events/{event_id}/book", headers={"Idempotency-Key": EXISTING_BOOKING_KEY},
                           json={"tickets": 2})
    assert replay.status_code == status.HTTP_201_CREATED and replay.json() == {"id": booking_id}
    unchanged = _snapshot(database_path) == after
    assert unchanged, "A pre-existing booking replay changed the seeded database"


def test_customer_can_find_and_book_a_released_demo_event(database_path, customer):
    seeded_events = _seeded_events(database_path)
    event = next(event for event in seeded_events if _release_group(event) == "normal")
    response = customer.get("/api/events/search", params={
        "name": event["name"], "venue": event["venue"], "category": event["category"], "include_release": True,
    })
    assert response.status_code == status.HTTP_200_OK
    (listed,) = [row for row in response.json() if row["id"] == event["id"]]
    assert listed["release_status"] == "released" and listed["seats_available"] == event["seats_available"]

    booked = customer.post(f"/api/events/{event['id']}/book", json={"tickets": 2, "expected_ticket_price": listed["ticket_price"]})

    assert booked.status_code == status.HTTP_201_CREATED
    state = _snapshot(database_path)
    saved = next(row for row in state["events"] if row["id"] == event["id"])
    assert saved["seats_available"] == event["seats_available"] - 2
    (booking,) = state["bookings"]
    assert booking["id"] == booked.json()["id"] and booking["event_id"] == event["id"]
    assert booking["total_price_minor_units"] == event["ticket_price_minor_units"] * 2
    assert Decimal(listed["ticket_price"]) * 100 == event["ticket_price_minor_units"]


@pytest.mark.parametrize(
    ("group", "detail"),
    [("scheduled", "Ticket sales have not opened yet"), ("sold-out", "Not enough seats available")],
    ids=["before-release", "sold-out"],
)
def test_unavailable_demo_events_reject_booking_without_writes(database_path, customer, group, detail):
    seeded_events = _seeded_events(database_path)
    event = next(event for event in seeded_events if _release_group(event) == group)
    before = _snapshot(database_path)

    rejected = customer.post(f"/api/events/{event['id']}/book", headers={"Idempotency-Key": "rejected-demo-checkout"},
                             json={"tickets": 1})

    assert rejected.status_code == status.HTTP_409_CONFLICT
    assert rejected.json()["detail"] == detail
    unchanged = _snapshot(database_path) == before
    assert unchanged, "A rejected demo booking changed the database"


def test_seed_rolls_back_all_new_rows_after_a_later_insert_fails(database_path, existing_booking):
    with closing(sqlite3.connect(database_path)) as connection, connection:
        connection.execute("""CREATE TRIGGER fail_demo_after_two_inserts BEFORE INSERT ON events
            WHEN NEW.event_code GLOB 'DEMO-*'
                 AND (SELECT count(*) FROM events WHERE event_code GLOB 'DEMO-*') >= 2
            BEGIN SELECT RAISE(ABORT, 'injected demo seed failure'); END""")
    before = _snapshot(database_path)

    failed = _run_seed(database_path)

    assert failed.returncode != 0
    unchanged = _snapshot(database_path) == before
    assert unchanged, "The failed seed must roll back newly inserted events and preserve existing data"
    with closing(sqlite3.connect(database_path)) as connection, connection:
        connection.execute("DROP TRIGGER fail_demo_after_two_inserts")
    _assert_command_succeeded(_run_seed(database_path))
    assert len(_snapshot(database_path)["events"]) == 19


def test_starting_application_does_not_seed_demo_data(database_path):
    result = _run_python(database_path, "-c", """
from fastapi.testclient import TestClient
from backend.main import app

with TestClient(app):
    pass
""")

    _assert_command_succeeded(result)
    assert not any(_snapshot(database_path).values())


@pytest.mark.parametrize("module", ["backend.event_schema", "backend.seed_demo"])
def test_importing_module_does_not_seed_demo_data(database_path, module):
    result = _run_python(database_path, "-c", "import importlib, sys; importlib.import_module(sys.argv[1])", module)

    _assert_command_succeeded(result)
    assert not any(_snapshot(database_path).values())
