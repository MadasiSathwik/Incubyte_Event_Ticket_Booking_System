import os
import sqlite3
from contextlib import closing

from fastapi import FastAPI, status
from pydantic import BaseModel

app = FastAPI()


class RegistrationRequest(BaseModel):
    email: str
    password: str


@app.post("/api/auth/register", status_code=status.HTTP_201_CREATED)
def register(registration: RegistrationRequest) -> dict[str, str]:
    database_path = os.getenv("TICKETS_DB_PATH", "tickets.sqlite3")
    with closing(sqlite3.connect(database_path)) as connection:
        connection.execute("CREATE TABLE IF NOT EXISTS users (email TEXT NOT NULL)")
        connection.execute("INSERT INTO users (email) VALUES (?)", (registration.email,))
        connection.commit()

    return {"email": registration.email}
