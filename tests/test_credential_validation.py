import getpass
import sqlite3
from contextlib import closing
from secrets import token_urlsafe

import pytest
from argon2 import PasswordHasher
from fastapi import status
from fastapi.testclient import TestClient

from backend.create_admin import main
from backend.main import app


BLANK_PASSWORDS = (pytest.param("", id="empty"), pytest.param(" \t ", id="whitespace-only"))
MALFORMED_EMAILS = (
    pytest.param("no-at-sign.example.com", id="missing-at-sign"),
    pytest.param("@example.com", id="missing-local-part"),
    pytest.param("has space@example.com", id="embedded-whitespace"),
)


@pytest.fixture
def database_path(tmp_path, monkeypatch):
    path = tmp_path / "tickets.sqlite3"
    monkeypatch.setenv("TICKETS_DB_PATH", str(path))
    return path


def _account_count(database_path):
    if not database_path.is_file():
        return 0

    with closing(sqlite3.connect(database_path)) as connection:
        users_table = connection.execute(
            "SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'users'"
        ).fetchone()
        if users_table is None:
            return 0

        return connection.execute("SELECT COUNT(*) FROM users").fetchone()[0]


def _seed_legacy_account(database_path, email, password):
    with closing(sqlite3.connect(database_path)) as connection, connection:
        connection.execute("CREATE TABLE users (email TEXT NOT NULL, password_hash TEXT)")
        connection.execute(
            "INSERT INTO users (email, password_hash) VALUES (?, ?)",
            (email, PasswordHasher().hash(password)),
        )


@pytest.mark.parametrize("password", BLANK_PASSWORDS)
def test_registration_rejects_blank_password_and_creates_no_account(database_path, password):
    with TestClient(app) as client:
        response = client.post(
            "/api/auth/register", json={"email": "customer@example.com", "password": password}
        )

    assert (response.status_code, _account_count(database_path)) == (
        status.HTTP_422_UNPROCESSABLE_CONTENT,
        0,
    )


@pytest.mark.parametrize("password", BLANK_PASSWORDS)
def test_login_rejects_blank_password_even_for_legacy_account(database_path, password):
    email = "legacy@example.com"
    _seed_legacy_account(database_path, email, password)

    with TestClient(app) as client:
        response = client.post("/api/auth/login", json={"email": email, "password": password})

    assert response.status_code in (
        status.HTTP_401_UNAUTHORIZED,
        status.HTTP_422_UNPROCESSABLE_CONTENT,
    )


def test_create_admin_rejects_empty_password_and_creates_no_account(database_path, monkeypatch):
    monkeypatch.setattr(getpass, "getpass", lambda prompt: "")

    exit_code = main(["admin@example.com"])

    assert (exit_code != 0, _account_count(database_path)) == (True, 0)


@pytest.mark.parametrize("endpoint", ("register", "login"))
def test_malformed_auth_request_does_not_echo_password(database_path, endpoint):
    password = f"dummy-password-marker-{token_urlsafe(16)}"
    with TestClient(app) as client:
        response = client.post(f"/api/auth/{endpoint}", json={"password": password})

    assert response.status_code == status.HTTP_422_UNPROCESSABLE_CONTENT
    password_exposed = password in response.text
    assert not password_exposed, "Validation response exposed the supplied password"


@pytest.mark.parametrize("email", MALFORMED_EMAILS)
def test_registration_rejects_malformed_email_and_creates_no_account(database_path, email):
    with TestClient(app) as client:
        response = client.post(
            "/api/auth/register", json={"email": email, "password": token_urlsafe(24)}
        )

    assert (response.status_code, _account_count(database_path)) == (
        status.HTTP_422_UNPROCESSABLE_CONTENT,
        0,
    )


@pytest.mark.parametrize("email", MALFORMED_EMAILS)
def test_login_rejects_malformed_email_even_for_legacy_account(database_path, email):
    password = token_urlsafe(24)
    _seed_legacy_account(database_path, email, password)

    with TestClient(app) as client:
        response = client.post("/api/auth/login", json={"email": email, "password": password})

    assert response.status_code in (
        status.HTTP_401_UNAUTHORIZED,
        status.HTTP_422_UNPROCESSABLE_CONTENT,
    )
