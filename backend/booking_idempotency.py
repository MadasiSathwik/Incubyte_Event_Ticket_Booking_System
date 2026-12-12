import sqlite3
from hashlib import sha256
from typing import Annotated

from fastapi import Header, HTTPException, status


MAX_KEY_LENGTH = 128
_KEY_REQUIREMENTS = f"1 to {MAX_KEY_LENGTH} characters, including a non-whitespace character"
IdempotencyKeyHeader = Annotated[
    str | None,
    Header(alias="Idempotency-Key", description=f"Customer-scoped key of {_KEY_REQUIREMENTS}."),
]
BookingFingerprint = tuple[int, int, int | None]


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
            PRIMARY KEY (customer_email, key_hash)
        )"""
    )
    record = connection.execute(
        """SELECT event_id, tickets, expected_price_minor_units, booking_id
           FROM booking_idempotency WHERE customer_email = ? AND key_hash = ?""",
        (customer_email, key_hash),
    ).fetchone()
    if record is None:
        return None

    event_id, tickets, expected_price_minor_units, booking_id = record
    if (event_id, tickets, expected_price_minor_units) != fingerprint:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Idempotency-Key was already used for a different booking request",
        )
    return booking_id


def record_booking_result(
    connection: sqlite3.Connection,
    customer_email: str,
    key_hash: str,
    fingerprint: BookingFingerprint,
    booking_id: int,
) -> None:
    connection.execute(
        """INSERT INTO booking_idempotency (
               customer_email, key_hash, event_id, tickets, expected_price_minor_units, booking_id
           ) VALUES (?, ?, ?, ?, ?, ?)""",
        (customer_email, key_hash, *fingerprint, booking_id),
    )
