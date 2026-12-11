import os
import re
import sqlite3
from contextlib import closing
from datetime import UTC, datetime, timedelta
from hashlib import sha256
from secrets import token_urlsafe
from typing import Annotated

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError
from fastapi import Depends, FastAPI, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel

app = FastAPI()
bearer_scheme = HTTPBearer(auto_error=False)


class RegistrationRequest(BaseModel):
    email: str
    password: str


class LoginRequest(BaseModel):
    email: str
    password: str


def _has_password_hash_column(connection: sqlite3.Connection) -> bool:
    columns = connection.execute("PRAGMA table_info(users)")
    return any(column[1] == "password_hash" for column in columns)


def _password_matches(password: str, password_hash: str | None) -> bool:
    if password_hash is None:
        return False

    try:
        return PasswordHasher().verify(password_hash, password)
    except (InvalidHashError, VerificationError):
        return False


def _token_hash(token: str) -> str:
    return sha256(token.encode("ascii")).hexdigest()


def require_session_email(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer_scheme)],
) -> str:
    unauthorized = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Authentication required",
        headers={"WWW-Authenticate": "Bearer"},
    )
    if credentials is None:
        raise unauthorized

    token = credentials.credentials.strip(" ")
    if re.fullmatch(r"[A-Za-z0-9._~+/\-]+=*", token) is None:
        raise unauthorized

    database_path = os.getenv("TICKETS_DB_PATH", "tickets.sqlite3")
    with closing(sqlite3.connect(database_path)) as connection:
        sessions_table = connection.execute(
            "SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'sessions'"
        ).fetchone()
        if sessions_table is None:
            raise unauthorized

        session = connection.execute(
            "SELECT email, expires_at FROM sessions WHERE token_hash = ?", (_token_hash(token),)
        ).fetchone()

    if session is None:
        raise unauthorized

    email, expires_at = session
    try:
        expiry = datetime.fromisoformat(expires_at)
    except (TypeError, ValueError):
        raise unauthorized from None
    if expiry.tzinfo is None or expiry <= datetime.now(UTC):
        raise unauthorized

    return email


@app.post("/api/auth/register", status_code=status.HTTP_201_CREATED)
def register(registration: RegistrationRequest) -> dict[str, str]:
    database_path = os.getenv("TICKETS_DB_PATH", "tickets.sqlite3")
    password_hash = PasswordHasher().hash(registration.password)

    with closing(sqlite3.connect(database_path)) as connection, connection:
        # Keep concurrent registrations from attempting the same schema upgrade.
        connection.execute("BEGIN IMMEDIATE")
        connection.execute(
            "CREATE TABLE IF NOT EXISTS users (email TEXT NOT NULL, password_hash TEXT)"
        )
        existing_user = connection.execute(
            "SELECT 1 FROM users WHERE email = ? LIMIT 1", (registration.email,)
        ).fetchone()
        if existing_user is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT, detail="Email already registered"
            )

        if not _has_password_hash_column(connection):
            connection.execute("ALTER TABLE users ADD COLUMN password_hash TEXT")

        connection.execute(
            "INSERT INTO users (email, password_hash) VALUES (?, ?)",
            (registration.email, password_hash),
        )

    return {"email": registration.email}


@app.post("/api/auth/login")
def login(credentials: LoginRequest) -> dict[str, str]:
    database_path = os.getenv("TICKETS_DB_PATH", "tickets.sqlite3")
    with closing(sqlite3.connect(database_path)) as connection, connection:
        user = None
        if _has_password_hash_column(connection):
            user = connection.execute(
                "SELECT password_hash FROM users WHERE email = ? LIMIT 1", (credentials.email,)
            ).fetchone()

        if user is None or not _password_matches(credentials.password, user[0]):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password"
            )

        access_token = token_urlsafe(32)
        token_hash = _token_hash(access_token)
        expires_at = (datetime.now(UTC) + timedelta(hours=1)).isoformat()
        connection.execute(
            """CREATE TABLE IF NOT EXISTS sessions (
                token_hash TEXT NOT NULL PRIMARY KEY,
                email TEXT NOT NULL,
                expires_at TEXT NOT NULL
            )"""
        )
        connection.execute(
            "INSERT INTO sessions (token_hash, email, expires_at) VALUES (?, ?, ?)",
            (token_hash, credentials.email, expires_at),
        )

    return {"access_token": access_token, "token_type": "bearer"}


@app.get("/api/events")
def list_events(_email: Annotated[str, Depends(require_session_email)]) -> list:
    return []
