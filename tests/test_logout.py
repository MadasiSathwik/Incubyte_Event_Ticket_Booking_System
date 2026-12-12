import sqlite3
from contextlib import closing
from datetime import UTC, datetime, timedelta
from hashlib import sha256
from secrets import token_urlsafe

import pytest
from fastapi import status
from fastapi.testclient import TestClient

from backend.main import app
from test_events import _register_and_log_in


@pytest.fixture
def database_path(tmp_path, monkeypatch):
    path = tmp_path / "tickets.sqlite3"
    monkeypatch.setenv("TICKETS_DB_PATH", str(path))
    return path


@pytest.fixture
def client(database_path):
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture
def customer_credentials(client):
    credentials = {"email": "logout-customer@example.com", "password": token_urlsafe(24)}
    registration = client.post("/api/auth/register", json=credentials)
    assert registration.status_code == status.HTTP_201_CREATED
    return credentials


def _login(client, credentials):
    response = client.post("/api/auth/login", json=credentials)
    assert response.status_code == status.HTTP_200_OK
    return response


def _bearer_headers(login_response):
    return {"Authorization": f"Bearer {login_response.json()['access_token']}"}


def _assert_no_store(response):
    cache_control = response.headers.get("Cache-Control", "")
    directives = {directive.strip().lower() for directive in cache_control.split(",")}
    assert "no-store" in directives


def test_logout_revokes_only_the_presented_session(client, customer_credentials):
    first_headers = _bearer_headers(_login(client, customer_credentials))
    second_headers = _bearer_headers(_login(client, customer_credentials))
    sessions_are_distinct = first_headers != second_headers
    assert sessions_are_distinct

    protected_paths = ("/api/auth/me", "/api/events")
    for path in protected_paths:
        assert client.get(path, headers=first_headers).status_code == status.HTTP_200_OK
        assert client.get(path, headers=second_headers).status_code == status.HTTP_200_OK

    logged_out = client.post("/api/auth/logout", headers=first_headers)
    assert logged_out.status_code == status.HTTP_204_NO_CONTENT
    assert logged_out.content == b""

    for path in protected_paths:
        assert client.get(path, headers=first_headers).status_code == status.HTTP_401_UNAUTHORIZED
        assert client.get(path, headers=second_headers).status_code == status.HTTP_200_OK


@pytest.mark.parametrize(
    "headers",
    (
        pytest.param({}, id="missing"),
        pytest.param({"Authorization": "Bearer unknown-session-token"}, id="invalid"),
    ),
)
def test_logout_rejects_missing_or_invalid_token(client, customer_credentials, headers):
    _login(client, customer_credentials)

    response = client.post("/api/auth/logout", headers=headers)

    assert response.status_code == status.HTTP_401_UNAUTHORIZED


def test_logout_rejects_expired_token(client, database_path, customer_credentials):
    login = _login(client, customer_credentials)
    headers = _bearer_headers(login)
    assert client.get("/api/auth/me", headers=headers).status_code == status.HTTP_200_OK

    token = login.json()["access_token"]
    token_hash = sha256(token.encode("ascii")).hexdigest()
    expires_at = (datetime.now(UTC) - timedelta(minutes=1)).isoformat()
    with closing(sqlite3.connect(database_path)) as connection, connection:
        updated = connection.execute(
            "UPDATE sessions SET expires_at = ? WHERE token_hash = ?", (expires_at, token_hash)
        )
        assert updated.rowcount == 1

    response = client.post("/api/auth/logout", headers=headers)

    assert response.status_code == status.HTTP_401_UNAUTHORIZED


def test_admin_can_log_out(client, database_path):
    headers = _register_and_log_in(
        client, "logout-admin@example.com", admin_database_path=database_path
    )
    profile = client.get("/api/auth/me", headers=headers)
    assert profile.status_code == status.HTTP_200_OK
    assert profile.json()["role"] == "admin"

    logged_out = client.post("/api/auth/logout", headers=headers)

    assert logged_out.status_code == status.HTTP_204_NO_CONTENT
    assert logged_out.content == b""
    assert client.get("/api/auth/me", headers=headers).status_code == status.HTTP_401_UNAUTHORIZED


def test_login_response_prevents_caching(client, customer_credentials):
    response = _login(client, customer_credentials)

    _assert_no_store(response)


def test_authenticated_profile_response_prevents_caching(client, customer_credentials):
    headers = _bearer_headers(_login(client, customer_credentials))
    response = client.get("/api/auth/me", headers=headers)

    assert response.status_code == status.HTTP_200_OK
    _assert_no_store(response)
