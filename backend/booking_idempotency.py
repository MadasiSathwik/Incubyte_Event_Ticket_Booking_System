import sqlite3
from contextlib import closing
from hashlib import sha256
from typing import Annotated

from fastapi import Header, HTTPException, status


MAX_KEY_LENGTH = 128
_KEY_REQUIREMENTS = f"1 to {MAX_KEY_LENGTH} characters, including a non-whitespace character"
IdempotencyKeyHeader = Annotated[
    str | None,
    Header(alias="Idempotency-Key", description=f"Customer-scoped key of {_KEY_REQUIREMENTS}."),
]
BookingFingerprint = tuple[int, int, int | None, str | None, str | None]


def hash_idempotency_key(key: str | None) -> str | None:
    if key is None:
        return None
    if len(key) > MAX_KEY_LENGTH or not key.strip():
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=f"Idempotency-Key must contain {_KEY_REQUIREMENTS}",
        )
    return sha256(key.encode("utf-8")).hexdigest()


def find_booking_replay(
    connection: sqlite3.Connection, customer_email: str, key_hash: str, fingerprint: BookingFingerprint
) -> int | None:
    connection.execute(
        """CREATE TABLE IF NOT EXISTS booking_idempotency (
            customer_email TEXT NOT NULL,
            key_hash TEXT NOT NULL,
            event_id INTEGER NOT NULL,
            tickets INTEGER NOT NULL,
            expected_price_minor_units INTEGER,
            booking_id INTEGER NOT NULL,
            expected_venue TEXT,
            expected_starts_at TEXT,
            PRIMARY KEY (customer_email, key_hash)
        )"""
    )
    with closing(connection.cursor()) as cursor:
        cursor.row_factory = sqlite3.Row
        record = cursor.execute(
            "SELECT * FROM booking_idempotency WHERE customer_email = ? AND key_hash = ?",
            (customer_email, key_hash),
        ).fetchone()
    if record is None:
        return None

    columns = record.keys()
    stored_fingerprint = (
        record["event_id"], record["tickets"], record["expected_price_minor_units"],
        record["expected_venue"] if "expected_venue" in columns else None,
        record["expected_starts_at"] if "expected_starts_at" in columns else None,
    )
    if stored_fingerprint != fingerprint:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Idempotency-Key was already used for a different booking request",
        )
    return record["booking_id"]


def record_booking_result(
    connection: sqlite3.Connection,
    customer_email: str,
    key_hash: str,
    fingerprint: BookingFingerprint,
    booking_id: int,
) -> None:
    # Upgrade only when recording a new result, inside the booking's write transaction.
    columns = {column[1] for column in connection.execute("PRAGMA table_info(booking_idempotency)")}
    for column in ("expected_venue", "expected_starts_at"):
        if column not in columns:
            connection.execute(f"ALTER TABLE booking_idempotency ADD COLUMN {column} TEXT")

    connection.execute(
        """INSERT INTO booking_idempotency (
               customer_email, key_hash, event_id, tickets, expected_price_minor_units,
               expected_venue, expected_starts_at, booking_id
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
        (customer_email, key_hash, *fingerprint, booking_id),
    )
