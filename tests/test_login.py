from secrets import token_urlsafe

from fastapi import status
from fastapi.testclient import TestClient

from backend.main import app


def test_registered_user_can_log_in_for_a_bearer_token(tmp_path, monkeypatch):
    database_path = tmp_path / "tickets.sqlite3"
    monkeypatch.setenv("TICKETS_DB_PATH", str(database_path))
    credentials = {
        "email": f"{token_urlsafe(12)}@example.com",
        "password": token_urlsafe(24),
    }

    with TestClient(app) as client:
        registration = client.post("/api/auth/register", json=credentials)
        assert registration.status_code == status.HTTP_201_CREATED

        login = client.post("/api/auth/login", json=credentials)
        assert login.status_code == status.HTTP_200_OK

    body = login.json()
    has_bearer_type = body.get("token_type") == "bearer"
    assert has_bearer_type, "Expected token_type to be bearer"

    access_token = body.get("access_token")
    has_access_token = isinstance(access_token, str) and bool(access_token)
    assert has_access_token, "Expected access_token to be a non-empty string"
