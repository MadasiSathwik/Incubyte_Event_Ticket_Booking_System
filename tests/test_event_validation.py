import sqlite3
from contextlib import closing
from datetime import UTC, datetime, timedelta

import pytest
from fastapi import status
from fastapi.testclient import TestClient

from backend.main import app
from test_events import _register_and_log_in


EVENT_TEXT_LIMITS = {"event_code": 50, "name": 200, "venue": 200, "category": 100}
EVENT_CODE = "EVT-VALIDATION"
INVALID_EVENT_TEXT = [
    pytest.param(field, value, id=f"{field}-{case}")
    for field, limit in EVENT_TEXT_LIMITS.items()
    for case, value in (("empty", ""), ("whitespace", " \t "), ("over-limit", "x" * (limit + 1)))
]


@pytest.fixture
def database_path(tmp_path, monkeypatch):
    path = tmp_path / "tickets.sqlite3"
    monkeypatch.setenv("TICKETS_DB_PATH", str(path))
    return path


@pytest.fixture
def admin(database_path):
    with TestClient(app) as client:
        client.headers.update(
            _register_and_log_in(client, "event-validation-admin@example.com", admin_database_path=database_path)
        )
        yield client


@pytest.fixture
def event_payload():
    return {
        "event_code": EVENT_CODE,
        "name": "Morning Quartet",
        "venue": "Oak Hall",
        "category": "concert",
        "starts_at": (datetime.now(UTC) + timedelta(days=7)).isoformat(),
        "ticket_price": "199.75",
        "seats_available": 12,
    }


@pytest.fixture(params=["POST", "PUT"], ids=["create", "edit"])
def event_write(request, admin, event_payload):
    method = request.param
    path = "/api/events"
    success_status = status.HTTP_201_CREATED
    if method == "PUT":
        original = {
            **event_payload,
            "event_code": "EVT-ORIGINAL",
            "name": "Evening Jazz",
            "venue": "Maple Hall",
            "category": "music",
            "starts_at": (datetime.fromisoformat(event_payload["starts_at"]) - timedelta(days=1)).isoformat(),
            "ticket_price": "249.50",
        }
        created = admin.post(path, json=original)
        assert created.status_code == status.HTTP_201_CREATED
        path = f"{path}/{created.json()['id']}"
        success_status = status.HTTP_200_OK

    def submit(payload):
        return admin.request(method, path, json=payload)

    return submit, success_status


def _stored_events(database_path):
    with closing(sqlite3.connect(f"{database_path.as_uri()}?mode=ro", uri=True)) as connection:
        if connection.execute("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'events'").fetchone() is None:
            return []
        connection.row_factory = sqlite3.Row
        return [dict(row) for row in connection.execute("SELECT * FROM events ORDER BY id")]


@pytest.mark.parametrize(("field", "value"), INVALID_EVENT_TEXT)
def test_invalid_event_text_returns_422_without_changing_events(event_write, database_path, event_payload, field, value):
    submit, _ = event_write
    before = _stored_events(database_path)

    response = submit({**event_payload, field: value})

    assert (response.status_code, _stored_events(database_path) == before) == (
        status.HTTP_422_UNPROCESSABLE_CONTENT, True
    )


@pytest.mark.parametrize(
    "text_fields",
    [
        pytest.param({field: "x" * limit for field, limit in EVENT_TEXT_LIMITS.items()}, id="maximum-lengths"),
        pytest.param({"name": "Música en São Paulo", "venue": "東京能楽堂"}, id="unicode"),
    ],
)
def test_valid_event_text_round_trips(event_write, admin, event_payload, text_fields):
    submit, success_status = event_write
    payload = {**event_payload, **text_fields}

    response = submit(payload)

    assert response.status_code == success_status
    events = admin.get("/api/events")
    assert events.status_code == status.HTTP_200_OK
    assert events.json() == [{"id": response.json()["id"], **payload}]


def test_exact_duplicate_event_code_returns_conflict(event_write, admin, database_path, event_payload):
    submit, _ = event_write
    created = admin.post("/api/events", json=event_payload)
    assert created.status_code == status.HTTP_201_CREATED
    before = _stored_events(database_path)

    conflict = submit(event_payload)

    assert conflict.status_code == status.HTTP_409_CONFLICT
    assert _stored_events(database_path) == before


@pytest.mark.parametrize("code", [EVENT_CODE.lower(), f" {EVENT_CODE} "], ids=["case", "padding"])
def test_event_code_comparison_remains_exact(event_write, admin, database_path, event_payload, code):
    submit, success_status = event_write
    created = admin.post("/api/events", json=event_payload)
    assert created.status_code == status.HTTP_201_CREATED

    response = submit({**event_payload, "event_code": code})

    assert response.status_code == success_status
    assert response.json()["event_code"] == code
    assert {event["event_code"] for event in _stored_events(database_path)} == {EVENT_CODE, code}
