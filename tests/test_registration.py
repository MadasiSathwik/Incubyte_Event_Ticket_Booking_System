import sqlite3
from contextlib import closing
from secrets import token_urlsafe

import pytest
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError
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


def test_registration_stores_argon2_password_hash(tmp_path, monkeypatch):
    database_path = tmp_path / "tickets.sqlite3"
    monkeypatch.setenv("TICKETS_DB_PATH", str(database_path))
    email = "festivalgoer@example.com"
    password = token_urlsafe(24)

    with TestClient(app) as client:
        response = client.post(
            "/api/auth/register", json={"email": email, "password": password}
        )

    assert response.status_code == status.HTTP_201_CREATED
    assert database_path.is_file(), "Registration did not create the SQLite database"

    with closing(sqlite3.connect(database_path)) as connection:
        connection.row_factory = sqlite3.Row
        row = connection.execute(
            "SELECT * FROM users WHERE email = ?", (email,)
        ).fetchone()

    assert row is not None, "Registration did not store a user row for the email"
    assert "password_hash" in row.keys(), "The users table is missing the password_hash column"

    stored_hash = row["password_hash"]
    hash_is_text = isinstance(stored_hash, (str, bytes))
    assert hash_is_text, "Registration did not store a password hash"
    differs_from_password = stored_hash != password
    assert differs_from_password, "Registration stored the submitted password verbatim"

    try:
        verified = PasswordHasher().verify(stored_hash, password)
    except (InvalidHashError, VerificationError):
        pytest.fail("The stored Argon2 hash did not verify", pytrace=False)

    assert verified, "The stored Argon2 hash did not verify"


def test_duplicate_registration_preserves_original_account(tmp_path, monkeypatch):
    database_path = tmp_path / "tickets.sqlite3"
    monkeypatch.setenv("TICKETS_DB_PATH", str(database_path))
    email = "repeat-fan@example.com"
    original_password = token_urlsafe(24)
    duplicate_password = token_urlsafe(32)

    with TestClient(app) as client:
        original_response = client.post(
            "/api/auth/register", json={"email": email, "password": original_password}
        )
        assert original_response.status_code == status.HTTP_201_CREATED

        duplicate_response = client.post(
            "/api/auth/register", json={"email": email, "password": duplicate_password}
        )
        assert duplicate_response.status_code == status.HTTP_409_CONFLICT

    assert database_path.is_file(), "Registration did not create the SQLite database"
    with closing(sqlite3.connect(database_path)) as connection:
        rows = connection.execute(
            "SELECT password_hash FROM users WHERE email = ?", (email,)
        ).fetchall()

    row_count = len(rows)
    assert row_count == 1, "Expected exactly one account for the email"

    stored_hash = rows[0][0]
    try:
        verified = PasswordHasher().verify(stored_hash, original_password)
    except (InvalidHashError, VerificationError):
        pytest.fail("The stored hash did not verify against the original password", pytrace=False)

    assert verified, "The stored hash did not verify against the original password"
