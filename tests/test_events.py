from datetime import UTC, datetime, timedelta
from secrets import token_urlsafe

from fastapi import status
from fastapi.testclient import TestClient

from backend.main import app


def test_list_events_requires_authentication():
    with TestClient(app) as client:
        response = client.get("/api/events")

    assert response.status_code == status.HTTP_401_UNAUTHORIZED


def test_regular_user_cannot_create_event(tmp_path, monkeypatch):
    database_path = tmp_path / "tickets.sqlite3"
    monkeypatch.setenv("TICKETS_DB_PATH", str(database_path))
    credentials = {"email": "regular-fan@example.com", "password": token_urlsafe(24)}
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
        registration = client.post("/api/auth/register", json=credentials)
        assert registration.status_code == status.HTTP_201_CREATED

        login = client.post("/api/auth/login", json=credentials)
        assert login.status_code == status.HTTP_200_OK
        access_token = login.json()["access_token"]

        response = client.post(
            "/api/events", headers={"Authorization": f"Bearer {access_token}"}, json=event
        )

    assert response.status_code == status.HTTP_403_FORBIDDEN
