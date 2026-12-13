import os
import sqlite3


# Keep SQLite's previous default wait explicit and bounded for each connection.
BUSY_TIMEOUT_SECONDS = 5.0


def get_database_path() -> str:
    return os.getenv("TICKETS_DB_PATH", "tickets.sqlite3")


def connect_database(database_path: str | None = None) -> sqlite3.Connection:
    if database_path is None:
        database_path = get_database_path()
    return sqlite3.connect(database_path, timeout=BUSY_TIMEOUT_SECONDS)


def is_sqlite_contention(error: sqlite3.OperationalError) -> bool:
    result_code = getattr(error, "sqlite_errorcode", None)
    if result_code is None:
        return False

    # Extended result codes keep the primary result code in the low byte.
    return (result_code & 0xFF) in (sqlite3.SQLITE_BUSY, sqlite3.SQLITE_LOCKED)
