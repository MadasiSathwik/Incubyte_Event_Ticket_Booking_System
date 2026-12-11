import os
import sqlite3
from contextlib import closing

from argon2 import PasswordHasher
from fastapi import FastAPI, HTTPException, status
from pydantic import BaseModel

app = FastAPI()


class RegistrationRequest(BaseModel):
    email: str
    password: str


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

        column_names = {column[1] for column in connection.execute("PRAGMA table_info(users)")}
        if "password_hash" not in column_names:
            connection.execute("ALTER TABLE users ADD COLUMN password_hash TEXT")

        connection.execute(
            "INSERT INTO users (email, password_hash) VALUES (?, ?)",
            (registration.email, password_hash),
        )

    return {"email": registration.email}
