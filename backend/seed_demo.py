import sqlite3
import sys
from calendar import SATURDAY
from dataclasses import dataclass
from datetime import UTC, datetime, time, timedelta, timezone

from backend.database import get_database_path
from backend.event_schema import event_write_transaction
from backend.main import EventCreateRequest


INDIA_TIME = timezone(timedelta(hours=5, minutes=30))


@dataclass(frozen=True)
class DemoEvent:
    code: str
    name: str
    venue: str
    category: str
    days_ahead: int
    local_start: time
    price_rupees: int
    seats_available: int
    release_after: timedelta | None = None
    weekday: int | None = None


CATALOGUE = (
    # Released events with normal availability.
    DemoEvent(
        "DEMO-DECCAN-INDIE", "Deccan Indie Nights", "Echo Yard Amphitheatre, Hyderabad", "Concert",
        days_ahead=7, local_start=time(19), price_rupees=799, seats_available=180,
    ),
    DemoEvent(
        "DEMO-HYD-ACOUSTIC", "Hyderabad Acoustic Sessions", "Paper Lantern Studio, Hyderabad", "Music",
        days_ahead=10, local_start=time(18, 30), price_rupees=449, seats_available=80,
    ),
    DemoEvent(
        "DEMO-LAUGH-LIVE", "Laugh Out Loud Live", "Punchline Room, Bengaluru", "Comedy",
        days_ahead=14, local_start=time(19, 30), price_rupees=649, seats_available=110,
    ),
    DemoEvent(
        "DEMO-LAST-CURTAIN", "The Last Curtain", "Harbour Playhouse, Mumbai", "Theater",
        days_ahead=18, local_start=time(19), price_rupees=950, seats_available=140,
    ),
    DemoEvent(
        "DEMO-AI-FUTURE", "Future of Artificial Intelligence", "Monsoon Innovation Centre, Bengaluru", "Tech",
        days_ahead=22, local_start=time(9, 30), price_rupees=1499, seats_available=260,
    ),
    DemoEvent(
        "DEMO-OPEN-SOURCE", "Open Source Community Meetup", "Riverbend Makers Hall, Pune", "Tech",
        days_ahead=26, local_start=time(10), price_rupees=0, seats_available=90,
    ),
    DemoEvent(
        "DEMO-HYD-CRICKET", "Hyderabad Premier Cricket Night", "Deccan Oval, Hyderabad", "Sports",
        days_ahead=30, local_start=time(18, 30), price_rupees=1199, seats_available=650,
    ),
    DemoEvent(
        "DEMO-CLASSICAL-MUSIC", "Classical Music Evening", "Lotus Recital Hall, Chennai", "Music",
        days_ahead=35, local_start=time(18), price_rupees=549, seats_available=125,
    ),
    DemoEvent(
        "DEMO-SUNSET-SESSIONS", "Sunset Music Sessions", "Fortside Courtyard, Warangal", "Music",
        days_ahead=42, local_start=time(17, 30), price_rupees=399, seats_available=115,
    ),
    DemoEvent(
        "DEMO-BADMINTON-FINALS", "Championship Badminton Finals", "Bayline Indoor Arena, Chennai", "Sports",
        days_ahead=48, local_start=time(16), price_rupees=799, seats_available=180,
    ),
    # Upcoming ticket releases.
    DemoEvent(
        "DEMO-NEON-BEATS", "Neon Beats Festival", "Neon Field Arena, Bengaluru", "Concert",
        days_ahead=24, local_start=time(19, 30), price_rupees=2499, seats_available=420,
        release_after=timedelta(minutes=45),
    ),
    DemoEvent(
        "DEMO-SHAKESPEARE-NIGHT", "A Night of Shakespeare", "Copper Lantern Theatre, Pune", "Theater",
        days_ahead=36, local_start=time(19), price_rupees=899, seats_available=160,
        release_after=timedelta(hours=18),
    ),
    DemoEvent(
        "DEMO-DEVELOPER-SUMMIT", "India Developer Summit", "Dockside Convention Hall, Mumbai", "Tech",
        days_ahead=60, local_start=time(9, 30), price_rupees=1999, seats_available=350,
        release_after=timedelta(days=3),
    ),
    DemoEvent(
        "DEMO-MIDNIGHT-CARNIVAL", "Midnight Carnival", "Moonrise Pavilion, Mumbai", "Concert",
        days_ahead=74, local_start=time(20, 30), price_rupees=1699, seats_available=300,
        release_after=timedelta(days=7, hours=6),
    ),
    # Released events with limited or zero inventory.
    DemoEvent(
        "DEMO-WEEKEND-COMEDY", "The Weekend Comedy Club", "Backstage Social Club, Pune", "Comedy",
        days_ahead=16, local_start=time(19, 30), price_rupees=599, seats_available=6, weekday=SATURDAY,
    ),
    DemoEvent(
        "DEMO-CITY-FOOTBALL", "City Football Championship", "Kakatiya City Grounds, Warangal", "Sports",
        days_ahead=52, local_start=time(17), price_rupees=299, seats_available=9,
    ),
    DemoEvent(
        "DEMO-STANDUP-SATURDAY", "Stand Up Saturday", "Bricklane Comedy Cellar, Hyderabad", "Comedy",
        days_ahead=20, local_start=time(20), price_rupees=749, seats_available=0, weekday=SATURDAY,
    ),
    DemoEvent(
        "DEMO-CLOUD-ENGINEERING", "Cloud Engineering Conference", "Marina Tech Forum, Chennai", "Tech",
        days_ahead=86, local_start=time(9, 30), price_rupees=1799, seats_available=0,
    ),
)


def _generate_catalogue(now: datetime) -> list[EventCreateRequest]:
    today = now.astimezone(INDIA_TIME).date()
    events = []
    for entry in CATALOGUE:
        event_date = today + timedelta(days=entry.days_ahead)
        if entry.weekday is not None:
            event_date += timedelta(days=(entry.weekday - event_date.weekday()) % 7)
        release = now + entry.release_after if entry.release_after is not None else None
        event = EventCreateRequest(
            event_code=entry.code,
            name=entry.name,
            venue=entry.venue,
            category=entry.category,
            starts_at=datetime.combine(event_date, entry.local_start, tzinfo=INDIA_TIME),
            ticket_price=entry.price_rupees,
            seats_available=entry.seats_available,
            booking_opens_at=release.isoformat() if release is not None else None,
        )
        if event.booking_opens_at is not None and event.booking_opens_at >= event.starts_at:
            raise ValueError("Demo ticket releases must precede their event start times")
        events.append(event)
    return events


def _insert_catalogue(database_path: str, events: list[EventCreateRequest]) -> int:
    with event_write_transaction(database_path, create_if_missing=True) as connection:
        inserted = connection.executemany(
            """INSERT INTO events (
                   event_code, name, venue, category, starts_at,
                   ticket_price_minor_units, seats_available, booking_opens_at
               )
               SELECT ?, ?, ?, ?, ?, ?, ?, ?
               WHERE NOT EXISTS (SELECT 1 FROM events WHERE event_code = ?)""",
            (
                (
                    event.event_code, event.name, event.venue, event.category, event.starts_at.isoformat(),
                    event.ticket_price_minor_units, event.seats_available,
                    event.booking_opens_at.isoformat() if event.booking_opens_at is not None else None,
                    event.event_code,
                )
                for event in events
            ),
        )
        return inserted.rowcount


def main() -> int:
    database_path = get_database_path()
    try:
        events = _generate_catalogue(datetime.now(UTC))
        created = _insert_catalogue(database_path, events)
    except sqlite3.Error as error:
        reason = getattr(error, "sqlite_errorname", type(error).__name__)
        print(f"Could not write the demo catalogue ({reason}).", file=sys.stderr)
        return 1
    except (ValueError, OverflowError):
        print("The demo catalogue contains invalid event data.", file=sys.stderr)
        return 1

    print(f"Demo catalogue complete. Created {created}, skipped {len(events) - created}.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
