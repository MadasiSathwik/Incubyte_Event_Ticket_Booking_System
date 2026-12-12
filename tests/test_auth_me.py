import sqlite3
from contextlib import closing
from secrets import token_urlsafe

from fastapi import status
from fastapi.testclient import TestClient

from backend.main import app


def test_auth_me_returns_email_and_current_role(tmp_path, monkeypatch):
    database_path = tmp_path / "tickets.sqlite3"
    monkeypatch.setenv("TICKETS_DB_PATH", str(database_path))
    email = "profile-fan@example.com"
    credentials = {"email": email, "password": token_urlsafe(24)}

    with TestClient(app) as client:
        registration = client.post("/api/auth/register", json=credentials)
        assert registration.status_code == status.HTTP_201_CREATED

        login = client.post("/api/auth/login", json=credentials)
        assert login.status_code == status.HTTP_200_OK
        headers = {"Authorization": f"Bearer {login.json()['access_token']}"}

        profile = client.get("/api/auth/me", headers=headers)
        assert profile.status_code == status.HTTP_200_OK
        matches_profile = profile.json() == {"email": email, "role": "user"}
        assert matches_profile, "Expected only the signed-in email and role 'user'"

        with closing(sqlite3.connect(database_path)) as connection, connection:
            connection.execute("UPDATE users SET role = ? WHERE email = ?", ("admin", email))

        promoted_profile = client.get("/api/auth/me", headers=headers)
        assert promoted_profile.status_code == status.HTTP_200_OK
        matches_promoted_profile = promoted_profile.json() == {"email": email, "role": "admin"}
        assert matches_promoted_profile, "Expected only the signed-in email and updated role 'admin'"
