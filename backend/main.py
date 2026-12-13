import re
import sqlite3
from contextlib import closing
from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal
from hashlib import sha256
from secrets import token_urlsafe
from typing import Annotated, Literal

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError
from email_validator import EmailNotValidError, validate_email
from fastapi import Depends, FastAPI, HTTPException, Request, Response, status
from fastapi.exception_handlers import request_validation_exception_handler
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import (
    AfterValidator,
    AwareDatetime,
    BaseModel,
    BeforeValidator,
    ConfigDict,
    Field,
    ValidationInfo,
    field_validator,
)

from backend.booking_idempotency import (
    IdempotencyKeyHeader,
    find_booking_replay,
    hash_idempotency_key,
    record_booking_result,
)
from backend.database import connect_database, is_sqlite_contention
from backend.event_schema import booking_opens_at_column, event_write_transaction


app = FastAPI()
bearer_scheme = HTTPBearer(auto_error=False)
SQLITE_MAX_INTEGER = 2**63 - 1
TicketPrice = Annotated[Decimal, Field(ge=0, le=Decimal(SQLITE_MAX_INTEGER) / 100, decimal_places=2)]
INVALID_EMAIL_MESSAGE = "Enter a valid email address."
BLANK_PASSWORD_MESSAGE = "Enter a password with at least one non-whitespace character."
AUTH_NO_STORE = {"Cache-Control": "no-store"}


def _price_in_minor_units(price: Decimal) -> int:
    return int(price * 100)


def validate_account_email(email: str) -> str:
    try:
        validate_email(email, check_deliverability=False, globally_deliverable=False)
    except EmailNotValidError:
        raise ValueError(INVALID_EMAIL_MESSAGE) from None
    return email


class CredentialsRequest(BaseModel):
    model_config = ConfigDict(hide_input_in_errors=True)

    email: Annotated[str, AfterValidator(validate_account_email)]
    password: str = Field(repr=False)

    @field_validator("password")
    @classmethod
    def validate_password(cls, password: str) -> str:
        if not password.strip():
            raise ValueError(BLANK_PASSWORD_MESSAGE)
        return password


class RegistrationRequest(CredentialsRequest):
    pass


class LoginRequest(CredentialsRequest):
    pass


def _validate_non_blank_event_text(text: str) -> str:
    if not text.strip():
        raise ValueError("Event text must contain at least one non-whitespace character")
    return text


def _normalize_utc(value: datetime, field_name: str) -> datetime:
    try:
        return value.astimezone(UTC)
    except OverflowError as error:
        raise ValueError(f"{field_name} is outside the supported UTC range") from error


EventVenue = Annotated[str, Field(min_length=1, max_length=200), AfterValidator(_validate_non_blank_event_text)]


class EventCreateRequest(BaseModel):
    event_code: str = Field(min_length=1, max_length=50)
    name: str = Field(min_length=1, max_length=200)
    venue: EventVenue
    category: str = Field(min_length=1, max_length=100)
    starts_at: AwareDatetime
    ticket_price: TicketPrice
    seats_available: int = Field(strict=True, ge=0, le=SQLITE_MAX_INTEGER)
    booking_opens_at: AwareDatetime | None = None

    @property
    def ticket_price_minor_units(self) -> int:
        return _price_in_minor_units(self.ticket_price)

    @field_validator("event_code", "name", "category")
    @classmethod
    def validate_non_blank_text(cls, text: str) -> str:
        return _validate_non_blank_event_text(text)

    @field_validator("booking_opens_at", mode="before")
    @classmethod
    def parse_booking_opens_at(cls, value: object) -> datetime | None:
        if value is None:
            return None
        if not isinstance(value, str):
            raise ValueError("Booking opening time must be an ISO 8601 timestamp")
        return datetime.fromisoformat(value)

    @field_validator("starts_at", "booking_opens_at")
    @classmethod
    def normalize_event_time(cls, value: datetime | None, info: ValidationInfo) -> datetime | None:
        if value is None:
            return None
        field_name = "Start time" if info.field_name == "starts_at" else "Booking opening time"
        return _normalize_utc(value, field_name)


class EventListItem(BaseModel):
    id: int
    event_code: str
    name: str
    venue: str
    category: str
    starts_at: str
    ticket_price: Decimal
    seats_available: int


class EventReleaseListItem(EventListItem):
    booking_opens_at: str | None
    release_status: Literal["scheduled", "released"]


EventDiscoveryItem = EventReleaseListItem | EventListItem


class AddSeatsRequest(BaseModel):
    seats: int = Field(strict=True, gt=0, le=SQLITE_MAX_INTEGER)


class BookingRequest(BaseModel):
    tickets: int = Field(strict=True, gt=0)
    expected_ticket_price: TicketPrice | None = None
    expected_venue: EventVenue | None = None
    expected_starts_at: AwareDatetime | None = None

    @field_validator("expected_starts_at", mode="before")
    @classmethod
    def parse_expected_start(cls, value: object) -> datetime | None:
        if value is None or isinstance(value, datetime):
            return value
        if not isinstance(value, str):
            raise ValueError("Expected start time must be an ISO 8601 timestamp")
        return datetime.fromisoformat(value)

    @field_validator("expected_starts_at")
    @classmethod
    def normalize_expected_start(cls, value: datetime | None) -> datetime | None:
        return _normalize_utc(value, "Expected start time") if value is not None else None


class BookingListItem(BaseModel):
    id: int
    event_id: int
    tickets: int
    total_price: Decimal
    booked_at: str
    status: str


class CustomerBookingDetails(BookingListItem):
    event_code: str
    event_name: str
    category: str
    venue: str
    starts_at: str
    can_cancel: bool


class AdminBookingListItem(BookingListItem):
    customer_email: str
    event_code: str
    event_name: str
    venue: str
    starts_at: str


def _table_exists(connection: sqlite3.Connection, table_name: str) -> bool:
    table = connection.execute(
        "SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = ?", (table_name,)
    ).fetchone()
    return table is not None


def _increase_available_seats(
    connection: sqlite3.Connection, event_id: int, seats: int, *, outstanding_tickets: int = 0
) -> int | None:
    available_limit = SQLITE_MAX_INTEGER - seats - outstanding_tickets
    if available_limit < 0:
        return None

    updated_event = connection.execute(
        """UPDATE events
           SET seats_available = seats_available + ?
           WHERE id = ? AND seats_available <= ?
           RETURNING seats_available""",
        (seats, event_id, available_limit),
    ).fetchone()
    return updated_event[0] if updated_event is not None else None


def _user_columns(connection: sqlite3.Connection) -> set[str]:
    return {column[1] for column in connection.execute("PRAGMA table_info(users)")}


def _get_user_role(email: str) -> str | None:
    with closing(connect_database()) as connection:
        columns = _user_columns(connection)
        if not columns:
            return None

        query = (
            "SELECT role FROM users WHERE email = ? LIMIT 1"
            if "role" in columns
            else "SELECT 'user' FROM users WHERE email = ? LIMIT 1"
        )
        user = connection.execute(query, (email,)).fetchone()

    return user[0] if user is not None else None


def _password_matches(password: str, password_hash: str | None) -> bool:
    if password_hash is None:
        return False

    try:
        return PasswordHasher().verify(password_hash, password)
    except (InvalidHashError, VerificationError):
        return False


def _token_hash(token: str) -> str:
    return sha256(token.encode("ascii")).hexdigest()


def _authentication_required() -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Authentication required",
        headers={"WWW-Authenticate": "Bearer"},
    )


def _require_session_token_hash(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer_scheme)],
) -> str:
    if credentials is None:
        raise _authentication_required()

    token = credentials.credentials.strip(" ")
    if re.fullmatch(r"[A-Za-z0-9._~+/\-]+=*", token) is None:
        raise _authentication_required()

    return _token_hash(token)


def _require_active_session_email(connection: sqlite3.Connection, token_hash: str) -> str:
    unauthorized = _authentication_required()
    if not _table_exists(connection, "sessions"):
        raise unauthorized

    session = connection.execute(
        "SELECT email, expires_at FROM sessions WHERE token_hash = ?", (token_hash,)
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


def require_session_email(token_hash: Annotated[str, Depends(_require_session_token_hash)]) -> str:
    with closing(connect_database()) as connection:
        return _require_active_session_email(connection, token_hash)


def require_admin(email: Annotated[str, Depends(require_session_email)]) -> str:
    if _get_user_role(email) != "admin":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Admin access required")

    return email


def require_customer(email: Annotated[str, Depends(require_session_email)]) -> str:
    role = _get_user_role(email)
    if role is None:
        raise _authentication_required()
    if role != "user":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Customer access required")

    return email


class EmailAlreadyRegisteredError(Exception):
    pass


def create_account(registration: RegistrationRequest, *, role: Literal["user", "admin"]) -> None:
    password_hash = PasswordHasher().hash(registration.password)

    with closing(connect_database()) as connection, connection:
        # Keep concurrent registrations from attempting the same schema upgrade.
        connection.execute("BEGIN IMMEDIATE")
        connection.execute(
            """CREATE TABLE IF NOT EXISTS users (
                email TEXT NOT NULL,
                password_hash TEXT,
                role TEXT NOT NULL DEFAULT 'user'
            )"""
        )
        existing_user = connection.execute(
            "SELECT 1 FROM users WHERE email = ? LIMIT 1", (registration.email,)
        ).fetchone()
        if existing_user is not None:
            raise EmailAlreadyRegisteredError

        columns = _user_columns(connection)
        if "password_hash" not in columns:
            connection.execute("ALTER TABLE users ADD COLUMN password_hash TEXT")
        if "role" not in columns:
            connection.execute("ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'user'")

        connection.execute(
            "INSERT INTO users (email, password_hash, role) VALUES (?, ?, ?)",
            (registration.email, password_hash, role),
        )


@app.post("/api/auth/register", status_code=status.HTTP_201_CREATED)
def register(registration: RegistrationRequest) -> dict[str, str]:
    try:
        create_account(registration, role="user")
    except EmailAlreadyRegisteredError:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail="Email already registered"
        ) from None

    return {"email": registration.email}


@app.post("/api/auth/login")
def login(credentials: LoginRequest, response: Response) -> dict[str, str]:
    with closing(connect_database()) as connection, connection:
        user = None
        if "password_hash" in _user_columns(connection):
            user = connection.execute(
                "SELECT password_hash FROM users WHERE email = ? LIMIT 1", (credentials.email,)
            ).fetchone()

        if user is None or not _password_matches(credentials.password, user[0]):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid email or password",
                headers=AUTH_NO_STORE,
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

    response.headers.update(AUTH_NO_STORE)
    return {"access_token": access_token, "token_type": "bearer"}


@app.post("/api/auth/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(token_hash: Annotated[str, Depends(_require_session_token_hash)]) -> Response:
    with closing(connect_database()) as connection, connection:
        connection.execute("BEGIN IMMEDIATE")
        _require_active_session_email(connection, token_hash)
        connection.execute("DELETE FROM sessions WHERE token_hash = ?", (token_hash,))

    return Response(status_code=status.HTTP_204_NO_CONTENT)


@app.exception_handler(sqlite3.OperationalError)
async def handle_sqlite_operational_error(_request: Request, error: sqlite3.OperationalError) -> Response:
    if not is_sqlite_contention(error):
        raise error

    return JSONResponse(
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        content={"detail": "Service temporarily busy. Please try again."},
        headers={"Retry-After": "1"},
    )


@app.exception_handler(RequestValidationError)
async def handle_request_validation_error(request: Request, error: RequestValidationError) -> Response:
    endpoint = request.scope.get("endpoint")
    if endpoint not in (register, login):
        return await request_validation_exception_handler(request, error)

    error_locations = {tuple(issue["loc"]) for issue in error.errors()}
    messages = {
        ("body", "email"): INVALID_EMAIL_MESSAGE,
        ("body", "password"): BLANK_PASSWORD_MESSAGE,
    }
    details = [
        {"loc": location, "msg": message, "type": "value_error"}
        for location, message in messages.items()
        if location in error_locations
    ]
    if not details:
        details = [
            {
                "loc": ("body",),
                "msg": "Send a JSON object with email and password.",
                "type": "value_error",
            }
        ]

    return JSONResponse(
        status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        content={"detail": details},
        headers=AUTH_NO_STORE if endpoint is login else None,
    )


@app.get("/api/auth/me")
def get_current_user(
    response: Response, email: Annotated[str, Depends(require_session_email)]
) -> dict[str, str]:
    role = _get_user_role(email)
    if role is None:
        raise _authentication_required()

    response.headers.update(AUTH_NO_STORE)
    return {"email": email, "role": role}


def _parse_calendar_date(value: str) -> date:
    calendar_date = date.fromisoformat(value)
    if calendar_date.isoformat() != value:
        raise ValueError("Use YYYY-MM-DD for date bounds")
    return calendar_date


CalendarDate = Annotated[date, BeforeValidator(_parse_calendar_date)]


def _tickets_released(booking_opens_at: str | None, now: datetime) -> bool:
    return booking_opens_at is None or datetime.fromisoformat(booking_opens_at) <= now


def _validate_release_before_start(booking_opens_at: datetime | None, starts_at: datetime) -> None:
    if booking_opens_at is not None and booking_opens_at >= starts_at:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="booking_opens_at must be earlier than starts_at",
        )


def _list_upcoming_events(
    *,
    name: str = "",
    venue: str = "",
    category: str = "",
    date_from: date | None = None,
    date_to: date | None = None,
    min_price: Decimal | None = None,
    max_price: Decimal | None = None,
    include_release: bool = False,
) -> list[EventDiscoveryItem]:
    now = datetime.now(UTC)
    starts_from = datetime.combine(date_from, time.min, UTC).isoformat() if date_from else None
    starts_through = datetime.combine(date_to, time.max, UTC).isoformat() if date_to else None
    with closing(connect_database()) as connection:
        connection.execute("BEGIN")
        if not _table_exists(connection, "events"):
            return []

        release_column = booking_opens_at_column(connection) if include_release else "NULL AS booking_opens_at"
        connection.row_factory = sqlite3.Row
        events = connection.execute(
            f"""SELECT id, event_code, name, venue, category, starts_at,
                       ticket_price_minor_units, seats_available, {release_column}
               FROM events
               WHERE starts_at > :starts_after
                 AND (:name = '' OR instr(lower(name), lower(:name)) > 0)
                 AND (:venue = '' OR instr(lower(venue), lower(:venue)) > 0)
                 AND (:category = '' OR lower(category) = lower(:category))
                 AND (:starts_from IS NULL OR starts_at >= :starts_from)
                 AND (:starts_through IS NULL OR starts_at <= :starts_through)
                 AND (:min_price_minor_units IS NULL OR ticket_price_minor_units >= :min_price_minor_units)
                 AND (:max_price_minor_units IS NULL OR ticket_price_minor_units <= :max_price_minor_units)
               ORDER BY starts_at ASC, id ASC""",
            {
                "starts_after": now.isoformat(),
                "name": name,
                "venue": venue,
                "category": category,
                "starts_from": starts_from,
                "starts_through": starts_through,
                "min_price_minor_units": _price_in_minor_units(min_price) if min_price is not None else None,
                "max_price_minor_units": _price_in_minor_units(max_price) if max_price is not None else None,
            },
        ).fetchall()

    result: list[EventDiscoveryItem] = []
    for event in events:
        fields = dict(event)
        booking_opens_at = fields.pop("booking_opens_at")
        fields["ticket_price"] = Decimal(fields.pop("ticket_price_minor_units")).scaleb(-2)
        if include_release:
            result.append(EventReleaseListItem(
                **fields,
                booking_opens_at=booking_opens_at,
                release_status="released" if _tickets_released(booking_opens_at, now) else "scheduled",
            ))
        else:
            result.append(EventListItem(**fields))
    return result


@app.get("/api/events")
def list_events(
    _email: Annotated[str, Depends(require_session_email)], include_release: bool = False
) -> list[EventDiscoveryItem]:
    return _list_upcoming_events(include_release=include_release)


@app.get("/api/events/search")
def search_events(
    _email: Annotated[str, Depends(require_session_email)],
    name: str = "",
    venue: str = "",
    category: str = "",
    date_from: CalendarDate | None = None,
    date_to: CalendarDate | None = None,
    min_price: TicketPrice | None = None,
    max_price: TicketPrice | None = None,
    include_release: bool = False,
) -> list[EventDiscoveryItem]:
    if date_from is not None and date_to is not None and date_from > date_to:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="date_from must be on or before date_to",
        )
    if min_price is not None and max_price is not None and min_price > max_price:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="min_price must be less than or equal to max_price",
        )

    return _list_upcoming_events(
        name=name if name.strip() else "",
        venue=venue.strip(),
        category=category.strip(),
        date_from=date_from,
        date_to=date_to,
        min_price=min_price,
        max_price=max_price,
        include_release=include_release,
    )


@app.post("/api/events", status_code=status.HTTP_201_CREATED)
def create_event(
    event: EventCreateRequest, _email: Annotated[str, Depends(require_admin)]
) -> dict[str, int | str]:
    booking_opens_at = event.booking_opens_at
    _validate_release_before_start(booking_opens_at, event.starts_at)
    with event_write_transaction(create_if_missing=True) as connection:
        created_event = connection.execute(
            """INSERT INTO events (
                event_code, name, venue, category, starts_at, ticket_price_minor_units, seats_available, booking_opens_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(event_code) DO NOTHING
            RETURNING id""",
            (
                event.event_code,
                event.name,
                event.venue,
                event.category,
                event.starts_at.isoformat(),
                event.ticket_price_minor_units,
                event.seats_available,
                booking_opens_at.isoformat() if booking_opens_at is not None else None,
            ),
        ).fetchone()
        if created_event is None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT, detail="Event code already exists"
            )

    return {"id": created_event[0], "event_code": event.event_code}


@app.put("/api/events/{event_id}")
def update_event(
    event_id: int, event: EventCreateRequest, _email: Annotated[str, Depends(require_admin)]
) -> dict[str, int | str]:
    event_not_found = HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found")
    if not 1 <= event_id <= SQLITE_MAX_INTEGER:
        raise event_not_found

    with event_write_transaction() as connection:
        if not _table_exists(connection, "events"):
            raise event_not_found

        existing_event = connection.execute(
            "SELECT booking_opens_at FROM events WHERE id = ?", (event_id,)
        ).fetchone()
        if existing_event is None:
            raise event_not_found

        booking_opens_at = event.booking_opens_at
        if "booking_opens_at" not in event.model_fields_set and existing_event[0] is not None:
            booking_opens_at = datetime.fromisoformat(existing_event[0])
        _validate_release_before_start(booking_opens_at, event.starts_at)

        if (
            booking_opens_at is not None
            and booking_opens_at > datetime.now(UTC)
            and _table_exists(connection, "bookings")
            and connection.execute(
                "SELECT 1 FROM bookings WHERE event_id = ? AND status = 'confirmed' LIMIT 1", (event_id,)
            ).fetchone() is not None
        ):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Cannot schedule a future release for an event with confirmed bookings",
            )

        try:
            updated_event = connection.execute(
                """UPDATE events
                   SET event_code = ?, name = ?, venue = ?, category = ?, starts_at = ?,
                       ticket_price_minor_units = ?, booking_opens_at = ?
                   WHERE id = ? AND seats_available = ?
                   RETURNING id, event_code""",
                (
                    event.event_code,
                    event.name,
                    event.venue,
                    event.category,
                    event.starts_at.isoformat(),
                    event.ticket_price_minor_units,
                    booking_opens_at.isoformat() if booking_opens_at is not None else None,
                    event_id,
                    event.seats_available,
                ),
            ).fetchone()
        except sqlite3.IntegrityError as error:
            if error.sqlite_errorcode != sqlite3.SQLITE_CONSTRAINT_UNIQUE:
                raise
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT, detail="Event code already exists"
            ) from None

        if updated_event is None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Seat availability does not match the current count",
            )

    return {"id": updated_event[0], "event_code": updated_event[1]}


@app.delete("/api/events/{event_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_event(event_id: int, _email: Annotated[str, Depends(require_admin)]) -> Response:
    event_not_found = HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found")
    if not 1 <= event_id <= SQLITE_MAX_INTEGER:
        raise event_not_found

    with event_write_transaction() as connection:
        if not _table_exists(connection, "events"):
            raise event_not_found

        event = connection.execute("SELECT 1 FROM events WHERE id = ?", (event_id,)).fetchone()
        if event is None:
            raise event_not_found

        if _table_exists(connection, "bookings"):
            booking = connection.execute(
                "SELECT 1 FROM bookings WHERE event_id = ? LIMIT 1", (event_id,)
            ).fetchone()
            if booking is not None:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="Event cannot be deleted because it has booking history",
                )

        connection.execute("DELETE FROM events WHERE id = ?", (event_id,))

    return Response(status_code=status.HTTP_204_NO_CONTENT)


@app.post("/api/events/{event_id}/add-seats")
def add_event_seats(
    event_id: int, addition: AddSeatsRequest, _email: Annotated[str, Depends(require_admin)]
) -> dict[str, int]:
    event_not_found = HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found")
    if not 1 <= event_id <= SQLITE_MAX_INTEGER:
        raise event_not_found

    with closing(connect_database()) as connection, connection:
        connection.execute("BEGIN IMMEDIATE")
        if not _table_exists(connection, "events"):
            raise event_not_found

        outstanding_tickets = 0
        if _table_exists(connection, "bookings"):
            # Sum in Python so even legacy totals beyond SQLite's integer range stay exact.
            outstanding_tickets = sum(
                tickets
                for (tickets,) in connection.execute(
                    "SELECT tickets FROM bookings WHERE event_id = ? AND status = 'confirmed'",
                    (event_id,),
                )
            )

        seats_available = _increase_available_seats(
            connection, event_id, addition.seats, outstanding_tickets=outstanding_tickets
        )
        if seats_available is None:
            event = connection.execute("SELECT 1 FROM events WHERE id = ?", (event_id,)).fetchone()
            if event is None:
                raise event_not_found
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT, detail="Seat count exceeds the supported maximum"
            )

    return {"id": event_id, "seats_available": seats_available}


@app.post("/api/events/{event_id}/book", status_code=status.HTTP_201_CREATED)
def book_event(
    event_id: int,
    booking: BookingRequest,
    customer_email: Annotated[str, Depends(require_customer)],
    idempotency_key: IdempotencyKeyHeader = None,
) -> dict[str, int]:
    event_not_found = HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found")
    if not 1 <= event_id <= SQLITE_MAX_INTEGER:
        raise event_not_found

    key_hash = hash_idempotency_key(idempotency_key)
    expected_price = booking.expected_ticket_price
    expected_price_minor_units = _price_in_minor_units(expected_price) if expected_price is not None else None
    expected_venue = booking.expected_venue
    expected_start = booking.expected_starts_at
    fingerprint = (
        event_id, booking.tickets, expected_price_minor_units, expected_venue,
        expected_start.isoformat() if expected_start is not None else None,
    )

    with closing(connect_database()) as connection, connection:
        connection.execute("BEGIN IMMEDIATE")
        if key_hash is not None:
            original_booking_id = find_booking_replay(connection, customer_email, key_hash, fingerprint)
            if original_booking_id is not None:
                return {"id": original_booking_id}

        if not _table_exists(connection, "events"):
            raise event_not_found

        release_column = booking_opens_at_column(connection)
        event = connection.execute(
            f"""SELECT venue, starts_at, ticket_price_minor_units, seats_available, {release_column}
                FROM events WHERE id = ?""",
            (event_id,),
        ).fetchone()
        if event is None:
            raise event_not_found

        venue, starts_at, price_minor_units, seats_available, booking_opens_at = event
        now = datetime.now(UTC)
        if not _tickets_released(booking_opens_at, now):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT, detail="Ticket sales have not opened yet"
            )
        if (
            (expected_venue is not None and expected_venue != venue)
            or (expected_start is not None and expected_start != datetime.fromisoformat(starts_at))
        ):
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Event details have changed")
        if expected_price_minor_units is not None and expected_price_minor_units != price_minor_units:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT, detail="Ticket price has changed"
            )

        booked_at = now.isoformat()
        if starts_at <= booked_at:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Event has already started")
        if booking.tickets > seats_available:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Not enough seats available")

        total_price_minor_units = price_minor_units * booking.tickets
        if total_price_minor_units > SQLITE_MAX_INTEGER:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT, detail="Booking total exceeds the supported amount"
            )

        connection.execute(
            """CREATE TABLE IF NOT EXISTS bookings (
                id INTEGER PRIMARY KEY,
                user_email TEXT NOT NULL,
                event_id INTEGER NOT NULL,
                tickets INTEGER NOT NULL,
                total_price_minor_units INTEGER NOT NULL,
                booked_at TEXT NOT NULL,
                status TEXT NOT NULL
            )"""
        )
        updated_event = connection.execute(
            "UPDATE events SET seats_available = seats_available - ? WHERE id = ?",
            (booking.tickets, event_id),
        )
        created_booking = connection.execute(
            """INSERT INTO bookings (
                user_email, event_id, tickets, total_price_minor_units, booked_at, status
            ) VALUES (?, ?, ?, ?, ?, 'confirmed')
            RETURNING id""",
            (customer_email, event_id, booking.tickets, total_price_minor_units, booked_at),
        ).fetchone()
        if updated_event.rowcount != 1 or created_booking is None:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail="Could not complete booking"
            )

        booking_id = created_booking[0]
        if key_hash is not None:
            record_booking_result(connection, customer_email, key_hash, fingerprint, booking_id)

    return {"id": booking_id}


def _cancellation_conflict_detail(booking_status: str, starts_at: str, now: datetime) -> str | None:
    if booking_status != "confirmed":
        return "Booking is already cancelled" if booking_status == "cancelled" else "Booking is not confirmed"
    if datetime.fromisoformat(starts_at) <= now:
        return "Event has already started"
    return None


@app.get("/api/bookings/me")
def list_my_bookings(
    response: Response,
    customer_email: Annotated[str, Depends(require_customer)],
    include_event: bool = False,
) -> list[CustomerBookingDetails | BookingListItem]:
    response.headers.update(AUTH_NO_STORE)
    with closing(connect_database()) as connection:
        if not _table_exists(connection, "bookings") or (include_event and not _table_exists(connection, "events")):
            return []

        event_columns = (
            ", events.event_code, events.name AS event_name, events.category, events.venue, events.starts_at"
            if include_event else ""
        )
        event_join = "JOIN events ON events.id = bookings.event_id" if include_event else ""
        connection.row_factory = sqlite3.Row
        bookings = connection.execute(
            f"""SELECT bookings.id, bookings.event_id, bookings.tickets, bookings.total_price_minor_units,
                       bookings.booked_at, bookings.status{event_columns}
               FROM bookings
               {event_join}
               WHERE bookings.user_email = ?
               ORDER BY bookings.booked_at DESC, bookings.id DESC""",
            (customer_email,),
        ).fetchall()

    now = datetime.now(UTC)
    result: list[CustomerBookingDetails | BookingListItem] = []
    for booking in bookings:
        fields = dict(booking)
        fields["total_price"] = Decimal(fields.pop("total_price_minor_units")).scaleb(-2)
        if include_event:
            can_cancel = _cancellation_conflict_detail(booking["status"], booking["starts_at"], now) is None
            result.append(CustomerBookingDetails(**fields, can_cancel=can_cancel))
        else:
            result.append(BookingListItem(**fields))
    return result


@app.get("/api/admin/bookings")
def list_admin_bookings(
    response: Response, _email: Annotated[str, Depends(require_admin)]
) -> list[AdminBookingListItem]:
    response.headers.update(AUTH_NO_STORE)
    with closing(connect_database()) as connection:
        if not _table_exists(connection, "bookings") or not _table_exists(connection, "events"):
            return []

        connection.row_factory = sqlite3.Row
        bookings = connection.execute(
            """SELECT bookings.id, bookings.user_email AS customer_email, bookings.event_id,
                      events.event_code, events.name AS event_name, events.venue, events.starts_at,
                      bookings.tickets, bookings.total_price_minor_units, bookings.booked_at,
                      bookings.status
               FROM bookings
               JOIN events ON events.id = bookings.event_id
               WHERE bookings.status IN ('confirmed', 'cancelled')
               ORDER BY bookings.booked_at DESC, bookings.id DESC"""
        ).fetchall()

    return [
        AdminBookingListItem(
            id=booking["id"],
            customer_email=booking["customer_email"],
            event_id=booking["event_id"],
            event_code=booking["event_code"],
            event_name=booking["event_name"],
            venue=booking["venue"],
            starts_at=booking["starts_at"],
            tickets=booking["tickets"],
            total_price=Decimal(booking["total_price_minor_units"]).scaleb(-2),
            booked_at=booking["booked_at"],
            status=booking["status"],
        )
        for booking in bookings
    ]


@app.post("/api/bookings/{booking_id}/cancel")
def cancel_booking(
    booking_id: int, customer_email: Annotated[str, Depends(require_customer)]
) -> dict[str, int | str]:
    booking_not_found = HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Booking not found")
    if not 1 <= booking_id <= SQLITE_MAX_INTEGER:
        raise booking_not_found

    with closing(connect_database()) as connection, connection:
        connection.execute("BEGIN IMMEDIATE")
        if not _table_exists(connection, "bookings") or not _table_exists(connection, "events"):
            raise booking_not_found

        booking = connection.execute(
            """SELECT bookings.event_id, bookings.tickets, bookings.status, events.starts_at
               FROM bookings JOIN events ON events.id = bookings.event_id
               WHERE bookings.id = ? AND bookings.user_email = ?""",
            (booking_id, customer_email),
        ).fetchone()
        if booking is None:
            raise booking_not_found

        event_id, tickets, booking_status, starts_at = booking
        detail = _cancellation_conflict_detail(booking_status, starts_at, datetime.now(UTC))
        if detail is not None:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=detail)

        updated_booking = connection.execute(
            "UPDATE bookings SET status = 'cancelled' WHERE id = ? AND user_email = ?",
            (booking_id, customer_email),
        )
        seats_available = _increase_available_seats(connection, event_id, tickets)
        if updated_booking.rowcount != 1 or seats_available is None:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Could not complete cancellation",
            )

    return {"id": booking_id, "status": "cancelled"}
