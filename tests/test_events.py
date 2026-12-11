import sqlite3
from contextlib import closing
from datetime import UTC, datetime, time, timedelta
from secrets import token_urlsafe

from fastapi import status
from fastapi.testclient import TestClient

from backend.main import app


def _register_and_log_in(client, email, *, admin_database_path=None):
    credentials = {"email": email, "password": token_urlsafe(24)}
    registration = client.post("/api/auth/register", json=credentials)
    assert registration.status_code == status.HTTP_201_CREATED

    if admin_database_path is not None:
        with closing(sqlite3.connect(admin_database_path)) as connection, connection:
            connection.execute("UPDATE users SET role = ? WHERE email = ?", ("admin", email))

    login = client.post("/api/auth/login", json=credentials)
    assert login.status_code == status.HTTP_200_OK
    return {"Authorization": f"Bearer {login.json()['access_token']}"}


def test_list_events_requires_authentication():
    with TestClient(app) as client:
        response = client.get("/api/events")

    assert response.status_code == status.HTTP_401_UNAUTHORIZED


def test_regular_user_cannot_create_event(tmp_path, monkeypatch):
    database_path = tmp_path / "tickets.sqlite3"
    monkeypatch.setenv("TICKETS_DB_PATH", str(database_path))
    starts_at = datetime.now(UTC) + timedelta(days=7)
    event = {
        "event_code": "EVT-REGULAR-001",
        "name": "Summer Sessions",
        "venue": "Maple Hall",
        "category": "music",
        "starts_at": starts_at.isoformat(),
        "ticket_price": 25.50,
        "seats_available": 50,
    }

    with TestClient(app) as client:
        headers = _register_and_log_in(client, "regular-fan@example.com")
        response = client.post("/api/events", headers=headers, json=event)

    assert response.status_code == status.HTTP_403_FORBIDDEN


def test_admin_can_create_and_persist_event(tmp_path, monkeypatch):
    database_path = tmp_path / "tickets.sqlite3"
    monkeypatch.setenv("TICKETS_DB_PATH", str(database_path))
    starts_at = datetime.now(UTC) + timedelta(days=7)
    event = {
        "event_code": "EVT-ADMIN-001",
        "name": "Evening Jazz",
        "venue": "Maple Hall",
        "category": "music",
        "starts_at": starts_at.isoformat(),
        "ticket_price": 249.50,
        "seats_available": 30,
    }

    with TestClient(app) as client:
        headers = _register_and_log_in(
            client, "event-organizer@example.com", admin_database_path=database_path
        )
        response = client.post("/api/events", headers=headers, json=event)

    assert response.status_code == status.HTTP_201_CREATED
    body = response.json()
    event_id = body.get("id")
    assert event_id is not None
    assert body["event_code"] == event["event_code"]

    with closing(sqlite3.connect(database_path)) as connection:
        rows = connection.execute(
            "SELECT event_code, name, seats_available FROM events WHERE id = ?", (event_id,)
        ).fetchall()

    assert len(rows) == 1
    assert rows[0] == (event["event_code"], event["name"], event["seats_available"])


def test_list_events_returns_only_upcoming_events(tmp_path, monkeypatch):
    database_path = tmp_path / "tickets.sqlite3"
    monkeypatch.setenv("TICKETS_DB_PATH", str(database_path))
    now = datetime.now(UTC)
    event_fields = {
        "venue": "Maple Hall",
        "category": "music",
        "ticket_price": 25.50,
        "seats_available": 30,
    }

    with TestClient(app) as client:
        admin_headers = _register_and_log_in(
            client, "listing-admin@example.com", admin_database_path=database_path
        )
        future_event = client.post(
            "/api/events",
            headers=admin_headers,
            json={
                **event_fields,
                "event_code": "FUTURE-01",
                "name": "Tomorrow's Jazz",
                "starts_at": (now + timedelta(days=1)).isoformat(),
            },
        )
        assert future_event.status_code == status.HTTP_201_CREATED
        future_event_id = future_event.json()["id"]

        past_event = client.post(
            "/api/events",
            headers=admin_headers,
            json={
                **event_fields,
                "event_code": "PAST-01",
                "name": "Yesterday's Jazz",
                "starts_at": (now - timedelta(days=1)).isoformat(),
            },
        )
        assert past_event.status_code == status.HTTP_201_CREATED

        user_headers = _register_and_log_in(client, "listing-fan@example.com")
        response = client.get("/api/events", headers=user_headers)

    assert response.status_code == status.HTTP_200_OK
    events = response.json()
    assert isinstance(events, list)
    assert [event["event_code"] for event in events] == ["FUTURE-01"]
    assert events[0]["id"] == future_event_id


def test_admin_can_add_seats_to_an_event(tmp_path, monkeypatch):
    database_path = tmp_path / "tickets.sqlite3"
    monkeypatch.setenv("TICKETS_DB_PATH", str(database_path))
    event = {
        "event_code": "EVT-ADD-SEATS-01",
        "name": "Evening Jazz",
        "venue": "Maple Hall",
        "category": "music",
        "starts_at": (datetime.now(UTC) + timedelta(days=7)).isoformat(),
        "ticket_price": 249.50,
        "seats_available": 3,
    }

    with TestClient(app) as client:
        admin_headers = _register_and_log_in(
            client, "seats-admin@example.com", admin_database_path=database_path
        )
        created = client.post("/api/events", headers=admin_headers, json=event)
        assert created.status_code == status.HTTP_201_CREATED
        event_id = created.json()["id"]

        updated = client.post(
            f"/api/events/{event_id}/add-seats", headers=admin_headers, json={"seats": 5}
        )
        assert updated.status_code == status.HTTP_200_OK

        listed = client.get("/api/events", headers=admin_headers)
        assert listed.status_code == status.HTTP_200_OK

    matching_events = [item for item in listed.json() if item["id"] == event_id]
    assert len(matching_events) == 1
    assert matching_events[0]["seats_available"] == 8


def test_admin_can_update_event_venue_and_price(tmp_path, monkeypatch):
    database_path = tmp_path / "tickets.sqlite3"
    monkeypatch.setenv("TICKETS_DB_PATH", str(database_path))
    event = {
        "event_code": "EVT-UPDATE-01",
        "name": "Evening Jazz",
        "venue": "Hall A",
        "category": "music",
        "starts_at": (datetime.now(UTC) + timedelta(days=7)).isoformat(),
        "ticket_price": "249.50",
        "seats_available": 30,
    }

    with TestClient(app) as client:
        admin_headers = _register_and_log_in(
            client, "update-admin@example.com", admin_database_path=database_path
        )
        created = client.post("/api/events", headers=admin_headers, json=event)
        assert created.status_code == status.HTTP_201_CREATED
        event_id = created.json()["id"]

        updated_event = {**event, "venue": "Hall B", "ticket_price": "199.75"}
        updated = client.put(f"/api/events/{event_id}", headers=admin_headers, json=updated_event)
        assert updated.status_code == status.HTTP_200_OK

        listed = client.get("/api/events", headers=admin_headers)
        assert listed.status_code == status.HTTP_200_OK

    matching_events = [item for item in listed.json() if item["id"] == event_id]
    assert len(matching_events) == 1
    saved_event = matching_events[0]
    assert saved_event["venue"] == "Hall B"
    assert saved_event["ticket_price"] == "199.75"
    assert saved_event["event_code"] == event["event_code"]
    assert saved_event["seats_available"] == event["seats_available"]


def test_admin_can_delete_an_unbooked_event(tmp_path, monkeypatch):
    database_path = tmp_path / "tickets.sqlite3"
    monkeypatch.setenv("TICKETS_DB_PATH", str(database_path))
    event = {
        "event_code": "EVT-DELETE-01",
        "name": "Evening Jazz",
        "venue": "Maple Hall",
        "category": "music",
        "starts_at": (datetime.now(UTC) + timedelta(days=7)).isoformat(),
        "ticket_price": "249.50",
        "seats_available": 30,
    }

    with TestClient(app) as client:
        admin_headers = _register_and_log_in(
            client, "delete-admin@example.com", admin_database_path=database_path
        )
        first = client.post("/api/events", headers=admin_headers, json=event)
        assert first.status_code == status.HTTP_201_CREATED
        first_id = first.json()["id"]

        second = client.post(
            "/api/events", headers=admin_headers, json={**event, "event_code": "EVT-DELETE-02"}
        )
        assert second.status_code == status.HTTP_201_CREATED
        second_id = second.json()["id"]

        deleted = client.delete(f"/api/events/{first_id}", headers=admin_headers)
        assert deleted.status_code == status.HTTP_204_NO_CONTENT
        assert deleted.content == b""

        listed = client.get("/api/events", headers=admin_headers)
        assert listed.status_code == status.HTTP_200_OK

    events = listed.json()
    assert isinstance(events, list)
    assert [item["id"] for item in events] == [second_id]


def test_search_by_name_returns_only_matching_upcoming_events(tmp_path, monkeypatch):
    database_path = tmp_path / "tickets.sqlite3"
    monkeypatch.setenv("TICKETS_DB_PATH", str(database_path))
    now = datetime.now(UTC)
    tomorrow = (now + timedelta(days=1)).isoformat()
    yesterday = (now - timedelta(days=1)).isoformat()
    event_fields = {"venue": "Maple Hall", "ticket_price": "249.50", "seats_available": 30}

    with TestClient(app) as client:
        admin_headers = _register_and_log_in(
            client, "search-admin@example.com", admin_database_path=database_path
        )
        friday_jazz = client.post(
            "/api/events",
            headers=admin_headers,
            json={
                **event_fields,
                "event_code": "SEARCH-JAZZ-FRIDAY",
                "name": "Friday Jazz Night",
                "category": "music",
                "starts_at": tomorrow,
            },
        )
        assert friday_jazz.status_code == status.HTTP_201_CREATED
        friday_jazz_id = friday_jazz.json()["id"]

        for event_code, name, category, starts_at in (
            ("SEARCH-TECH", "Tech Meetup", "technology", tomorrow),
            ("SEARCH-JAZZ-PAST", "Yesterday's Jazz Show", "music", yesterday),
        ):
            created = client.post(
                "/api/events",
                headers=admin_headers,
                json={
                    **event_fields,
                    "event_code": event_code,
                    "name": name,
                    "category": category,
                    "starts_at": starts_at,
                },
            )
            assert created.status_code == status.HTTP_201_CREATED

        user_headers = _register_and_log_in(client, "search-fan@example.com")
        response = client.get("/api/events/search", headers=user_headers, params={"name": "jazz"})

    assert response.status_code == status.HTTP_200_OK
    assert [event["id"] for event in response.json()] == [friday_jazz_id]


def test_search_combines_venue_and_category_filters(tmp_path, monkeypatch):
    database_path = tmp_path / "tickets.sqlite3"
    monkeypatch.setenv("TICKETS_DB_PATH", str(database_path))
    event = {
        "event_code": "SEARCH-CITY-CONCERT",
        "name": "City Hall Concert",
        "venue": "City Hall",
        "category": "concert",
        "starts_at": (datetime.now(UTC) + timedelta(days=1)).isoformat(),
        "ticket_price": "249.50",
        "seats_available": 30,
    }

    with TestClient(app) as client:
        admin_headers = _register_and_log_in(
            client, "venue-search-admin@example.com", admin_database_path=database_path
        )
        first = client.post("/api/events", headers=admin_headers, json=event)
        assert first.status_code == status.HTTP_201_CREATED
        first_event_id = first.json()["id"]

        for other_event in (
            {
                **event,
                "event_code": "SEARCH-CITY-CONFERENCE",
                "name": "City Hall Conference",
                "category": "conference",
            },
            {
                **event,
                "event_code": "SEARCH-RIVERSIDE-CONCERT",
                "name": "Riverside Concert",
                "venue": "Riverside Arena",
            },
        ):
            created = client.post("/api/events", headers=admin_headers, json=other_event)
            assert created.status_code == status.HTTP_201_CREATED

        user_headers = _register_and_log_in(client, "venue-search-fan@example.com")
        response = client.get(
            "/api/events/search",
            headers=user_headers,
            params={"venue": "City Hall", "category": "concert"},
        )

    assert response.status_code == status.HTTP_200_OK
    assert [item["id"] for item in response.json()] == [first_event_id]


def test_search_combines_inclusive_date_and_price_ranges(tmp_path, monkeypatch):
    database_path = tmp_path / "tickets.sqlite3"
    monkeypatch.setenv("TICKETS_DB_PATH", str(database_path))
    today = datetime.now(UTC).date()
    first_date = today + timedelta(days=2)
    last_date = today + timedelta(days=4)
    events = (
        ("RANGE-LOWER", first_date, "100.00"),
        ("RANGE-UPPER", last_date, "250.00"),
        ("RANGE-EARLY", today + timedelta(days=1), "175.00"),
        ("RANGE-LATE", today + timedelta(days=5), "175.00"),
        ("RANGE-BELOW", today + timedelta(days=3), "99.99"),
        ("RANGE-ABOVE", today + timedelta(days=3), "250.01"),
    )

    with TestClient(app) as client:
        admin_headers = _register_and_log_in(
            client, "range-search-admin@example.com", admin_database_path=database_path
        )
        created_ids = []
        for event_code, event_date, price in events:
            starts_at = datetime.combine(event_date, time(12), tzinfo=UTC)
            created = client.post(
                "/api/events",
                headers=admin_headers,
                json={
                    "event_code": event_code,
                    "name": "Evening Jazz",
                    "venue": "Maple Hall",
                    "category": "concert",
                    "starts_at": starts_at.isoformat(),
                    "ticket_price": price,
                    "seats_available": 30,
                },
            )
            assert created.status_code == status.HTTP_201_CREATED
            created_ids.append(created.json()["id"])

        user_headers = _register_and_log_in(client, "range-search-fan@example.com")
        response = client.get(
            "/api/events/search",
            headers=user_headers,
            params={
                "date_from": first_date.isoformat(),
                "date_to": last_date.isoformat(),
                "min_price": "100.00",
                "max_price": "250.00",
            },
        )

    assert response.status_code == status.HTTP_200_OK
    assert [event["id"] for event in response.json()] == created_ids[:2]
