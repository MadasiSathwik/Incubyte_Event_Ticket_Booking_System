import sqlite3
from contextlib import closing

from fastapi import status
from fastapi.testclient import TestClient

from backend.main import app


def test_successful_registration():
    with TestClient(app) as client:
        response = client.post(
            "/api/auth/register",
            json={"email": "fan@example.com", "password": "FictionalFanPass!42"},
        )

    assert response.status_code == status.HTTP_201_CREATED


def test_registration_persists_email_in_sqlite(tmp_path, monkeypatch):
    database_path = tmp_path / "tickets.sqlite3"
    monkeypatch.setenv("TICKETS_DB_PATH", str(database_path))
    email = "concertgoer@example.com"

    with TestClient(app) as client:
        response = client.post(
            "/api/auth/register",
            json={"email": email, "password": "FictionalConcertPass!42"},
        )

    assert response.status_code == status.HTTP_201_CREATED
    assert database_path.is_file(), "Registration did not create the SQLite database"

    with closing(sqlite3.connect(database_path)) as connection:
        rows = connection.execute(
            "SELECT email FROM users WHERE email = ?", (email,)
        ).fetchall()

    assert rows == [(email,)]
