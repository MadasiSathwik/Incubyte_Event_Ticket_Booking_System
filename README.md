# Event Ticket Booking System

[![CI](https://github.com/MadasiSathwik/Incubyte_Event_Ticket_Booking_System/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/MadasiSathwik/Incubyte_Event_Ticket_Booking_System/actions/workflows/ci.yml)

A full-stack ticket booking application for the Incubyte Software Craftsperson assessment. Customers discover upcoming events, reserve available tickets, and manage their bookings. Administrators maintain the catalogue, schedule ticket releases, and review booking history. SQLite persists accounts, sessions, events, and bookings.

Admin Mail:
madasisathwik2005@gmail.com
Password:
Sathwik@02#

## Features

| Customer | Administrator |
| --- | --- |
| Register, sign in, and sign out | Sign in with an administrator account created using the local CLI |
| Browse upcoming events and filter by name, venue, category, date, and price | Create, edit, and delete eligible events with unique event codes |
| View availability and scheduled ticket releases | Release tickets immediately or at a scheduled time and add seats |
| Confirm a quantity and review changes to price, venue, or start time before booking | View confirmed and cancelled bookings with their original totals |
| View the digital ticket wallet and cancel eligible bookings before the event starts | Inspect customer email, ticket quantities, and booking status in the admin history |

## Stack and architecture

- **Backend** uses Python, FastAPI, Pydantic, Uvicorn, SQLite, Argon2, pytest, and HTTPX.
- **Frontend** uses React, TypeScript, Vite, Tailwind CSS, Vitest, React Testing Library, and jsdom.
- **CI** uses GitHub Actions with separate backend and frontend jobs.

```mermaid
flowchart LR
    Customer["Customer"] --> UI["React and TypeScript UI"]
    Administrator["Administrator"] --> UI
    UI -->|"Relative /api requests via Vite in development"| API["FastAPI"]
    API --> Auth["Bearer authentication and role checks"]
    Auth --> Events["Event and inventory operations"]
    Auth --> Booking["Booking, cancellation and history"]
    Events --> DB[("SQLite database")]
    Booking --> DB
    Auth --> DB
    CLI["Administrator and demo seed CLIs"] --> DB
```

| Path | Responsibility |
| --- | --- |
| `backend/main.py` | API routes, validation, and business rules |
| `backend/database.py`, `backend/event_schema.py`, `backend/booking_idempotency.py` | SQLite connections, compatible schema upgrades, and purchase replay records |
| `backend/create_admin.py`, `backend/seed_demo.py` | Local administration and demo data |
| `frontend/src/` | React UI, components, and frontend tests |
| `tests/` | Backend integration and regression tests |
| `requirements.txt`, `constraints.txt`, `frontend/package-lock.json` | Dependency versions |
| [`.github/workflows/ci.yml`](.github/workflows/ci.yml) | CI jobs |
| [`docs/TEST_REPORT.md`](docs/TEST_REPORT.md) | Test coverage, results, and verification limits |

## Fresh-clone setup

Use Git, **Python 3.13.9** and **Node.js 22.20.0** as recorded in `.python-version` and `.node-version`. The clean Windows setup used npm 10.9.3. Ubuntu 24.04 is covered by CI. The POSIX commands also apply on macOS with these runtimes installed. macOS startup has not been independently exercised. SQLite is supplied by Python.

Before creating the virtual environment, check that `python --version` on Windows or `python3 --version` on Linux/macOS, and `node --version` in either shell, resolve to the intended versions. Vite forwards `/api` to port `8000` on the loopback address.

### Windows PowerShell

Run the backend from the repository root in the first terminal.

```powershell
git clone https://github.com/MadasiSathwik/Incubyte_Event_Ticket_Booking_System.git
Set-Location Incubyte_Event_Ticket_Booking_System
python -m venv .venv
$projectPython = '.\.venv\Scripts\python.exe'
& $projectPython -m pip install -r requirements.txt
& $projectPython -m pip check

New-Item -ItemType Directory -Force .local | Out-Null
$env:TICKETS_DB_PATH = Join-Path $PWD '.local\tickets.sqlite3'
& $projectPython -m backend.create_admin reviewer@example.com
& $projectPython -m backend.seed_demo
& $projectPython -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

From the repository root in a second terminal, run the frontend. `npm.cmd` works even if the PowerShell script execution policy blocks the npm launcher script.

```powershell
npm.cmd --prefix frontend ci
npm.cmd --prefix frontend run dev -- --host 127.0.0.1 --port 5173 --strictPort
```

### Linux or macOS

Run the backend from the repository root in the first terminal.

```bash
git clone https://github.com/MadasiSathwik/Incubyte_Event_Ticket_Booking_System.git
cd Incubyte_Event_Ticket_Booking_System
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python -m pip check

mkdir -p .local
export TICKETS_DB_PATH="$PWD/.local/tickets.sqlite3"
.venv/bin/python -m backend.create_admin reviewer@example.com
.venv/bin/python -m backend.seed_demo
.venv/bin/python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

Run the frontend from the repository root in a second terminal.

```bash
npm --prefix frontend ci
npm --prefix frontend run dev -- --host 127.0.0.1 --port 5173 --strictPort
```

Open the [application](http://127.0.0.1:5173/) and [Swagger UI](http://127.0.0.1:8000/docs). The [OpenAPI JSON](http://127.0.0.1:8000/openapi.json) is available from the same backend.

### Database and demo accounts

- `TICKETS_DB_PATH` selects the SQLite file. When unset, the backend uses `tickets.sqlite3` relative to its working directory. Use the same absolute path for the backend and both CLIs. The setup commands select an ignored database in `.local/`.
- `backend.create_admin` prompts interactively for a password. Sign in with the address and password you set. Register a separate customer account through the application for the booking flow.
- `backend.seed_demo` creates up to 18 fictional events with dates relative to the current time. The catalogue includes free, available, limited, sold-out, and scheduled events. Rerunning the command skips existing event codes and preserves their rows. Use a fresh demo database to regenerate dates after the original events have passed.

For a reviewer walkthrough, use the customer account to filter events, reserve tickets, and cancel a booking in **My Bookings**. Then sign in as the administrator and use **All Bookings** to check the cancelled entry and its original total.

## API

In Swagger UI, call `POST /api/auth/login` and enter the returned access token through **Authorize**. Outside Swagger, send `Authorization: Bearer <access_token>`. Both roles can browse events. Event management and the admin booking list require an administrator. Purchases, the customer wallet, and cancellation require a customer account.

| Method and path | Access | Purpose |
| --- | --- | --- |
| `POST /api/auth/register` | Public | Register a customer using `email` and `password` |
| `POST /api/auth/login` | Public | Sign in and return a bearer token |
| `GET /api/auth/me` | Signed in | Return current email and role |
| `POST /api/auth/logout` | Signed in | Revoke the presented session |
| `GET /api/events` | Signed in | List upcoming events. Use `include_release=true` for release details. |
| `GET /api/events/search` | Signed in | Filter by `name`, `venue`, `category`, `date_from`, `date_to`, `min_price`, and `max_price`. Also accepts `include_release=true`. |
| `POST /api/events` | Admin | Create an event |
| `PUT /api/events/{event_id}` | Admin | Edit event details, schedule, and pricing |
| `DELETE /api/events/{event_id}` | Admin | Delete an event with no booking history |
| `POST /api/events/{event_id}/add-seats` | Admin | Increase availability using a positive integer `seats` |
| `POST /api/events/{event_id}/book` | Customer | Reserve tickets. Accepts an optional `Idempotency-Key` header. |
| `GET /api/bookings/me` | Customer | List own bookings. Use `include_event=true` for event details and cancellation eligibility. |
| `POST /api/bookings/{booking_id}/cancel` | Customer | Cancel an eligible booking owned by the caller |
| `GET /api/admin/bookings` | Admin | List customer bookings with status and original totals |

Search dates are inclusive UTC calendar bounds in `YYYY-MM-DD` format. Event timestamps use timezone-aware ISO 8601, and the UI displays local times. Use decimal strings for prices.

For `POST /api/events/{event_id}/book`, use the event ID and terms returned by discovery. Send a customer bearer token and a unique `Idempotency-Key` for the purchase intent. An example request body follows.

```json
{
  "tickets": 2,
  "expected_ticket_price": "1499.00",
  "expected_venue": "Gachibowli Stadium, Hyderabad",
  "expected_starts_at": "2035-12-31T16:30:00+00:00"
}
```

A successful booking returns `201` with the assigned booking ID, for example `{"id": 42}`. A successful cancellation returns `200` with the booking ID and `status: "cancelled"`.

## Booking, scheduling, and recovery

Passwords are hashed with Argon2. Sessions use random bearer tokens with a one-hour expiry. SQLite stores token digests, and logout revokes the active token. The server applies role and booking ownership checks.

1. **Publish and release.** An event can open immediately or at a future `booking_opens_at` before its start. A scheduled event is visible before release, and the discovery UI refreshes around the release boundary. The server controls booking eligibility.
2. **Reserve and commit.** The request schema requires a positive whole-number quantity. Within `BEGIN IMMEDIATE`, the booking route checks release, start time, availability, and any supplied expectations. It commits the booking, seat deduction, original total in minor units, and keyed result together. Admin seat additions use the same write-lock policy. Temporary SQLite contention returns `503` with `Retry-After: 1`.
3. **Reconfirm changes.** The UI sends `expected_ticket_price`, `expected_venue`, and `expected_starts_at` with the displayed offer. `409` with `Ticket price has changed` or `Event details have changed` causes the UI to refresh the offer and ask for confirmation. Start times are compared as UTC instants. Clients can also supply only `tickets` or `tickets` and the expected price.
4. **Retry safely.** The backend scopes each key to a customer and compares the full purchase intent. It resolves an exact replay before checking the current offer, returning the existing booking ID without another seat deduction. A changed intent under the same key returns `409`. A newly confirmed offer uses a new key.
5. **Cancel and restore.** The customer can cancel an owned, confirmed booking before the start time. The server marks the booking cancelled and restores its seats in one transaction. History keeps the original total even if the event is later repriced.

### Recovering an uncertain booking

If a request times out or its response is lost, the app keeps the pending intent in `sessionStorage` for the verified customer in that browser tab. After a reload or session expiry, sign in as the same customer and choose the recovery action. Recovery sends the original quantity, price, venue, start time, and idempotency key. If the original purchase committed, the API returns its booking ID without deducting seats again. The app waits for the customer to initiate recovery.

When browser storage is unavailable, the active page keeps the retry intent in memory and shows a storage warning. Check **My Bookings** before starting another purchase if a reload interrupts recovery. Stored recovery data contains the purchase intent and key, while passwords and bearer tokens stay out of browser storage.

## Testing and CI

Run these commands from the repository root. The backend fixture assigns every test a temporary database. See the [test report](docs/TEST_REPORT.md) for isolated outer database commands, coverage, and recorded results.

| Check | Windows PowerShell | Linux or macOS |
| --- | --- | --- |
| Python dependency consistency | `.\.venv\Scripts\python.exe -m pip check` | `.venv/bin/python -m pip check` |
| Backend tests | `.\.venv\Scripts\python.exe -m pytest -q` | `.venv/bin/python -m pytest -q` |
| Frontend tests | `npm.cmd --prefix frontend test` | `npm --prefix frontend test` |
| TypeScript and production build | `npm.cmd --prefix frontend run build` | `npm --prefix frontend run build` |

The Actions workflow runs on pushes and pull requests. It installs constrained Python dependencies and runs `pip check` and pytest with a runner-local SQLite path. The frontend job runs `npm ci`, Vitest, and `tsc --noEmit && vite build`.

Final local verification confirmed **376 tests passed** (224 backend and 152 frontend), with zero TypeScript errors and a successful production build. See the [test report](docs/TEST_REPORT.md) for the timings and two-worker frontend run. Both jobs passed in [GitHub Actions CI #4 for `9beb5a9`](https://github.com/MadasiSathwik/Incubyte_Event_Ticket_Booking_System/actions/runs/49121712124).

### Test-driven development

Regression tests established the failing behavior first. Focused implementation changes followed and were checked against the regression and compatibility suites. Examples include database isolation (`cfe2c57` → `e20af04`), SQLite contention (`8d9c44a` → `f7abcbd`), event-detail confirmation on the backend (`46f2a2c` → `eb0ee6d`) and frontend (`0a3a792` → `fe5f716`), and booking recovery after an uncertain outcome (D1 Red `3106e7b` → implementation `9beb5a9`).

## Known limitations

- Recovery across reload requires working `sessionStorage` in the same browser tab. Without storage, the active page can still retry in memory.
- SQLite serializes write transactions. The project is configured for a local, single-instance demonstration.
- Case-insensitive discovery uses SQLite's built-in `lower()`, which has limited Unicode case folding. Browser numbers also lose precision for integers above JavaScript's safe integer range.
- The Vite proxy is a development setting. Serving the production build requires a host that routes `/api` to FastAPI.

## Screenshots

Personal identifiers have been masked in the screenshots to protect user privacy.

### Login page

![Event Ticket Booking sign-in page with email and password fields and a Create account link](docs/screenshots/Login_Page.png)

*Customers can sign in or create an account from the landing page.*

### Customer dashboard

![Explore Events dashboard with search, category filters, and a featured Deccan Indie Nights card](docs/screenshots/User_Dashboard.png)

*The customer dashboard shows upcoming events with venues, local start times, prices, and seat availability.*

### Ticket booking

![Ticket booking drawer for Deccan Indie Nights with event details, quantity controls, and the price total](docs/screenshots/Ticket_booking_form.png)

*The booking drawer shows the event details and updates the total for the selected quantity.*

### Booking confirmation

![Customer dashboard with a Booking Confirmed banner, booking reference, and ticket count](docs/screenshots/User_Booking_Confirmation.png)

*A successful booking shows the event, booking reference, and confirmed ticket count.*

### Customer ticket wallet

![My Bookings wallet with status filters, booking totals, and cancellation controls on eligible tickets](docs/screenshots/User_Booking_History.png)

*Customers can review upcoming, past, and cancelled bookings and cancel eligible tickets.*

### Admin event management

![Admin event management dashboard with inventory and release summaries and controls to create, edit, delete, or add seats](docs/screenshots/Admin_Event_Management_Dashboard.png)

*Administrators manage event schedules, ticket releases, and seat availability from the event catalogue.*

### Admin all bookings

![Read-only admin bookings table with booking references, event details, ticket counts, totals, and statuses](docs/screenshots/Admin_All_Booking_History.png)

*Administrators can review confirmed and cancelled bookings alongside their recorded totals.*

## My AI Usage

| Tool | Assistance |
| --- | --- |
| ChatGPT | Assessment interpretation, planning, debugging guidance, prompt preparation, and review. |
| OpenAI Codex | Backend development, regression testing, SQLite reliability, reproducible setup, CI, and audits. |
| Gemini through Antigravity | Frontend implementation, UI design, artwork, component tests, and interaction fixes. |

## ChatGPT – Prompt Framing and Development Guidance

I primarily used ChatGPT to structure and refine my prompts
before providing them to Codex and Gemini Antigravity.

My usage included:

- Converting my requirements into clear English instructions.
- Structuring prompts around Red, Green and Refactor phases.
- Clarifying assessment requirements.
- Reviewing implementation and test results.
- Discussing debugging approaches and edge cases.
- Framing Git commit messages.
- Improving documentation and submission preparation.

The implementation was carried out using Codex and Gemini
Antigravity, with iterative testing and review throughout
the development process.

Suggestions were evaluated using repository inspection, Red/Green regressions, disposable SQLite probes, browser checks, and CI results. The [test report](docs/TEST_REPORT.md) records which checks passed and which still need confirmation.

- The early authentication implementation used validation responses that could echo a submitted password. Credential regressions (`68c3f9f`) established the failure and the redaction fix (`be17c89`) corrected it.
- The initial checkout design treated price as the only term requiring reconfirmation. Audit evidence showed that a stale venue or schedule could still be booked. The backend (`46f2a2c` → `eb0ee6d`) and frontend (`0a3a792` → `fe5f716`) regressions led to explicit offer matching and reconfirmation.
- An independent audit reproduced a duplicate purchase when a committed response was lost and the customer refreshed. The recovery tests in `3106e7b` captured the failure. Gemini through Antigravity completed and locally verified the Green and Refactor steps in `9beb5a9`, including persistence, re-authentication, and the storage fallback.

The recorded work shows where AI assistance helped and where it needed verification. Suggestions accelerated implementation and test design. Concurrency, validation, and uncertain network outcomes needed direct evidence before the corresponding changes could be considered complete.

**Author review required.** Confirm that this section reflects how the tools were used and add your own reflection if requested. The submission requires the complete original ChatGPT, Codex, and Gemini conversations or public share links under `prompts/`. That archive is pending. Verify that each share link opens for a reviewer before submission.
