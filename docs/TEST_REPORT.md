# Test Report

## Final local verification

| Check | Result | Evidence |
| --- | --- | --- |
| Complete backend pytest suite | **224 passed, 2 warnings** | 107.50 seconds |
| Complete frontend Vitest suite | **152 passed across 14 test files** | 28.29 seconds |
| Two-worker frontend verification | **152 passed** | 64.33 seconds. This rerun is excluded from the combined count. |
| Combined automated tests | **376 passed** | 224 backend and 152 frontend |
| TypeScript | **Zero errors** | `tsc --noEmit` |
| Production build | **Passed** | `npm run build` |
| Whitespace checks | **Passed** | Final local verification |

Gemini through Antigravity completed and locally verified the D1 Green and Refactor steps in `9beb5a9`. **GitHub Actions CI #4 passed both the backend and frontend jobs for that commit.** [Hosted CI run #4](https://github.com/MadasiSathwik/Incubyte_Event_Ticket_Booking_System/actions/runs/49121712124)

The earlier [hosted CI run for `fe5f716`](https://github.com/MadasiSathwik/Incubyte_Event_Ticket_Booking_System/actions/runs/49110803482) passed both jobs on Ubuntu 24.04 with Python 3.13.9 and Node.js 22.20.0. That run included `pip check`. An earlier clean Windows setup installed the pinned dependencies on those runtime versions with npm 10.9.3.

## Strategy and suite inventory

- **Unit tests** exercise deterministic helpers such as [event artwork selection](../frontend/src/UiPolish.test.tsx#L257).
- **Backend integration tests** use FastAPI TestClient with disposable SQLite files, independent connections to inspect writes, controlled clocks, and injected write failures. Concurrency regressions use barriers or explicit locks.
- **Frontend component and regression tests** use React Testing Library and Vitest in jsdom. Mocked API responses and timers exercise rendering, request payloads, validation, and retry logic through user actions.

The repository has **21 backend test modules** and **14 frontend test modules** including the D1 recovery suite. Module counts describe the repository inventory. Pass counts above describe actual execution.

| Backend area | Files under `tests/` |
| --- | --- |
| Auth and account setup | `test_registration.py`, `test_login.py`, `test_logout.py`, `test_auth_me.py`, `test_create_admin.py`, `test_credential_validation.py` |
| Event discovery, administration, and permissions | `test_events.py`, `test_event_validation.py`, `test_event_identity.py`, `test_role_permissions.py` |
| Booking, pricing, event changes, and inventory | `test_bookings.py`, `test_booking_price.py`, `test_booking_event_changes.py`, `test_booking_idempotency.py`, `test_seat_capacity.py` |
| Releases and booking history | `test_event_release.py`, `test_customer_booking_details.py`, `test_admin_bookings.py` |
| SQLite and demo tooling | `test_database_isolation.py`, `test_database_contention.py`, `test_seed_demo.py` |

| Frontend area | Files under `frontend/src/` |
| --- | --- |
| App, authentication, logout, and navigation | `App.test.tsx`, `AuthScreen.test.tsx`, `Logout.test.tsx`, `RedesignFeatures.test.tsx` |
| Booking and recovery | `BookingPrice.test.tsx`, `BookingEventChanges.test.tsx`, `BookingIdempotency.test.tsx`, `BookingNavigationRetry.test.tsx`, `BookingRecovery.test.tsx` |
| Discovery, presentation, and ticket releases | `CustomerDiscovery.test.tsx`, `CustomerEventRelease.test.tsx`, `AdminEventRelease.test.tsx`, `UiPolish.test.tsx` |
| Digital ticket wallet | `CustomerTicketWallet.test.tsx` |

## Business-rule coverage

| Rule | Representative automated evidence |
| --- | --- |
| Authentication and access | Credential validation and redaction, session expiry and logout, role separation, and customer data isolation. [Role rules](../tests/test_role_permissions.py) · [Credential validation](../tests/test_credential_validation.py) · [Logout](../tests/test_logout.py) |
| Event discovery and administration | Combined search filters, inclusive date and price bounds, unique event codes, event editing, eligible deletion, and seat additions. [Events](../tests/test_events.py) · [Validation](../tests/test_event_validation.py) |
| Scheduled release and event start | Booking is denied before release, accepted at release, and denied at start. Client tests cover availability refresh and admin scheduling. [Backend release boundaries](../tests/test_event_release.py) · [Frontend refresh](../frontend/src/CustomerEventRelease.test.tsx) |
| Inventory and concurrent booking | Two customers racing for the last seat produce one successful booking. Repeat or simultaneous cancellation restores seats once. Failed writes roll back the booking and inventory changes. [Contention and rollback](../tests/test_database_contention.py) · [Seat capacity](../tests/test_seat_capacity.py) |
| Idempotency | Exact replay returns the original booking ID. A changed request under the same key conflicts. Keys are customer-scoped and remain retryable after a rolled-back purchase. [Idempotency](../tests/test_booking_idempotency.py) |
| Price, venue, and start-time protection | Stale offers are rejected without writes. Equivalent UTC instants match, and an event edit committed before the booking lock is detected. The client refreshes the offer and requests explicit confirmation. [D2 backend](../tests/test_booking_event_changes.py) · [D2 frontend](../frontend/src/BookingEventChanges.test.tsx) |
| History and cancellation | The wallet preserves original totals and displays current event information. Cancellation checks ownership and start time. Admin history includes confirmed and cancelled bookings. [Customer details](../tests/test_customer_booking_details.py) · [Admin history](../tests/test_admin_bookings.py) · [Wallet UI](../frontend/src/CustomerTicketWallet.test.tsx) |
| Isolation, migration, and demo catalogue | Per-test SQLite paths override inherited paths. Tests cover CLI subprocesses, legacy data, the 18-event demo distribution, stable codes, and rollback on failed seeding. [Database isolation](../tests/test_database_isolation.py) · [Legacy events](../tests/test_event_release.py) · [Demo seed](../tests/test_seed_demo.py) |
| D1 reload and session recovery | The locally passing regressions cover `sessionStorage` persistence for the verified customer, re-authentication after reload or session expiry, exact same-key replay, and explicit recovery without an automatic purchase. They also check account separation, the in-memory fallback when storage fails, and exclusion of passwords and bearer tokens from recovery data. [D1 frontend](../frontend/src/BookingRecovery.test.tsx) |

Independent disposable-database probes verified legacy idempotency migration, exact replay after an application restart, and rollback of a partial schema upgrade when its second `ALTER TABLE` was denied. In the earlier backend verification on `0a3a792`, all 224 tests passed using Windows, Python 3.13.7, and SQLite 3.50.4. That run left the inherited sentinel byte-for-byte unchanged and created no fallback database in the checkout. The previously timed-out subprocess case completed in 6.10 seconds with its existing 45-second limit.

## Reproduce the checks

Use the installation commands in the [README](../README.md). Run from the repository root in a separate test terminal. The commands give pytest and its child processes disposable storage and leave the demo database outside the run.

### Windows PowerShell

```powershell
$testRoot = Join-Path ([System.IO.Path]::GetTempPath()) ("tickets-test-" + [guid]::NewGuid())
New-Item -ItemType Directory -Path $testRoot | Out-Null
$env:TICKETS_DB_PATH = Join-Path $testRoot 'outer.sqlite3'
$env:TEMP = $testRoot
$env:TMP = $testRoot
$env:TMPDIR = $testRoot
.\.venv\Scripts\python.exe -m pip check
.\.venv\Scripts\python.exe -m pytest -q --basetemp (Join-Path $testRoot 'pytest') tests
npm.cmd --prefix frontend test
npm.cmd --prefix frontend run build
```

### Linux or macOS

```bash
test_root="$(mktemp -d)"
export TICKETS_DB_PATH="$test_root/outer.sqlite3"
export TMPDIR="$test_root"
.venv/bin/python -m pip check
.venv/bin/python -m pytest -q --basetemp "$test_root/pytest" tests
npm --prefix frontend test
npm --prefix frontend run build
```

The [CI workflow](../.github/workflows/ci.yml) uses the same test and build scripts, runs on pushes and pull requests, and gives the backend job an isolated SQLite path under the runner's temp directory.

## Representative Red and Green commits

| Change | Red | Green |
| --- | --- | --- |
| Customer-scoped idempotency | `4e96b4c` | `faf1bbb` |
| Automatic test database isolation | `cfe2c57` | `e20af04` |
| Retryable SQLite contention | `8d9c44a` | `f7abcbd` |
| Backend event-detail protection | `46f2a2c` | `eb0ee6d` |
| Frontend event-detail reconfirmation | `0a3a792` | `fe5f716` |
| D1 replay after browser reload | `3106e7b` | `9beb5a9` |

## Warnings and verification limits

- The final backend run reported two warnings. Earlier verification identified a Starlette HTTPX TestClient deprecation warning.
- Earlier Windows verification saw a database-isolation subprocess timeout. The case passed separately and within its existing limit in the subsequent full verification on `0a3a792`.
- jsdom interaction tests cover component behavior under mock responses. Earlier browser checks sampled key screens and workflows.
- This report does not claim macOS execution, load-test results, or production deployment verification.
