import re
import sqlite3
from collections.abc import Iterator
from contextlib import closing, contextmanager

from backend.database import connect_database


_CREATE_EVENTS_TABLE = """CREATE TABLE events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    venue TEXT NOT NULL,
    category TEXT NOT NULL,
    starts_at TEXT NOT NULL,
    ticket_price_minor_units INTEGER NOT NULL,
    seats_available INTEGER NOT NULL,
    booking_opens_at TEXT
)"""
_EVENT_ID_DEFINITION = re.compile(
    r'CREATE TABLE\s+(?:events|"events"|`events`|\[events\])\s*'
    r'(?P<definition>\(\s*(?:id|"id"|`id`|\[id\])\s+INTEGER\s+PRIMARY\s+KEY)'
    r'(?P<autoincrement>\s+AUTOINCREMENT)?(?=\s*,)',
    re.IGNORECASE,
)


def _events_schema(connection: sqlite3.Connection) -> str | None:
    row = connection.execute(
        "SELECT sql FROM sqlite_schema WHERE type = 'table' AND name = 'events'"
    ).fetchone()
    return row[0] if row is not None else None


def _has_booking_opens_at(connection: sqlite3.Connection) -> bool:
    return any(column[1] == "booking_opens_at" for column in connection.execute("PRAGMA table_info(events)"))


def booking_opens_at_column(connection: sqlite3.Connection) -> str:
    return "booking_opens_at" if _has_booking_opens_at(connection) else "NULL AS booking_opens_at"


def _event_id_definition(schema: str) -> re.Match[str]:
    match = _EVENT_ID_DEFINITION.match(schema)
    if match is None:
        raise sqlite3.OperationalError("Unsupported events primary key definition")
    return match


def _rebuild_events_table(
    connection: sqlite3.Connection, schema: str, event_id: re.Match[str]
) -> None:
    # Retain the legacy table constraints and any explicit indexes and triggers.
    schema_objects = connection.execute(
        """SELECT sql FROM sqlite_schema
           WHERE tbl_name = 'events' AND type IN ('index', 'trigger') AND sql IS NOT NULL"""
    ).fetchall()
    columns = ", ".join(
        '"' + column[1].replace('"', '""') + '"'
        for column in connection.execute("PRAGMA table_xinfo(events)")
        if column[6] == 0
    )
    connection.execute(
        f"CREATE TABLE events_migration {event_id['definition']} AUTOINCREMENT{schema[event_id.end():]}"
    )
    connection.execute(f"INSERT INTO events_migration ({columns}) SELECT {columns} FROM events")
    connection.execute("DROP TABLE events")

    # Views and triggers on other tables can still refer to the name events.
    legacy_alter_table = connection.execute("PRAGMA legacy_alter_table").fetchone()[0]
    connection.execute("PRAGMA legacy_alter_table = ON")
    try:
        connection.execute("ALTER TABLE events_migration RENAME TO events")
    finally:
        connection.execute(f"PRAGMA legacy_alter_table = {legacy_alter_table}")

    for (ddl,) in schema_objects:
        connection.execute(ddl)


def _ensure_events_schema(connection: sqlite3.Connection, *, create_if_missing: bool) -> None:
    schema = _events_schema(connection)
    if schema is None and not create_if_missing:
        return
    if (
        schema is not None
        and _event_id_definition(schema)["autoincrement"]
        and _has_booking_opens_at(connection)
    ):
        return

    # Dropping the old table must not trigger foreign key actions on its bookings.
    foreign_keys = connection.execute("PRAGMA foreign_keys").fetchone()[0]
    connection.execute("PRAGMA foreign_keys = OFF")
    try:
        with connection:
            connection.execute("BEGIN IMMEDIATE")
            schema = _events_schema(connection)
            if schema is None:
                if create_if_missing:
                    connection.execute(_CREATE_EVENTS_TABLE)
                return

            event_id = _event_id_definition(schema)
            if event_id["autoincrement"] is None:
                _rebuild_events_table(connection, schema, event_id)
                if foreign_keys and connection.execute("PRAGMA foreign_key_check").fetchone() is not None:
                    raise sqlite3.IntegrityError("Event migration failed the foreign key check")
            if not _has_booking_opens_at(connection):
                connection.execute("ALTER TABLE events ADD COLUMN booking_opens_at TEXT")
    finally:
        connection.execute(f"PRAGMA foreign_keys = {foreign_keys}")


@contextmanager
def event_write_transaction(
    database_path: str | None = None, *, create_if_missing: bool = False
) -> Iterator[sqlite3.Connection]:
    with closing(connect_database(database_path)) as connection:
        _ensure_events_schema(connection, create_if_missing=create_if_missing)
        with connection:
            connection.execute("BEGIN IMMEDIATE")
            yield connection
