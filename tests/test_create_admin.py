import getpass
import sqlite3
from contextlib import closing
from secrets import token_urlsafe
from unittest.mock import Mock

from fastapi import status
from fastapi.testclient import TestClient

from backend.main import app


def test_create_admin_command_creates_admin_and_rejects_existing_customer(tmp_path, monkeypatch):
    database_path = tmp_path / "tickets.sqlite3"
    monkeypatch.setenv("TICKETS_DB_PATH", str(database_path))
    admin = {"email": "local-admin@example.com", "password": token_urlsafe(24)}
    password_prompt = Mock(return_value=admin["password"])
    monkeypatch.setattr(getpass, "getpass", password_prompt)

    from backend.create_admin import main

    assert main([admin["email"]]) == 0
    password_prompt.assert_called()

    with TestClient(app) as client:
        login = client.post("/api/auth/login", json=admin)
        assert login.status_code == status.HTTP_200_OK
        headers = {"Authorization": f"Bearer {login.json()['access_token']}"}
        profile = client.get("/api/auth/me", headers=headers)
        assert profile.status_code == status.HTTP_200_OK
        matches_profile = profile.json() == {"email": admin["email"], "role": "admin"}
        assert matches_profile, "Expected the new admin's email and role"

        customer = {"email": "existing-customer@example.com", "password": token_urlsafe(24)}
        registration = client.post("/api/auth/register", json=customer)
        assert registration.status_code == status.HTTP_201_CREATED

        account_query = "SELECT password_hash, role FROM users WHERE email = ?"
        account_params = (customer["email"],)
        with closing(sqlite3.connect(database_path)) as connection:
            original = connection.execute(account_query, account_params).fetchall()
            assert len(original) == 1 and original[0][1] == "user"

            password_prompt.return_value = token_urlsafe(32)
            exit_code = main([customer["email"]])
            assert isinstance(exit_code, int) and exit_code != 0

            saved = connection.execute(account_query, account_params).fetchall()

        account_unchanged = saved == original
        assert account_unchanged, "Expected the original customer account to remain intact"
        customer_login = client.post("/api/auth/login", json=customer)
        assert customer_login.status_code == status.HTTP_200_OK
