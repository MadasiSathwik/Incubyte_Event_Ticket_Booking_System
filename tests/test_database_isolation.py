import os
import sqlite3
import subprocess
import sys
from contextlib import closing
from pathlib import Path

import pytest


PROJECT_ROOT = Path(__file__).resolve().parents[1]
REGISTRATION_SMOKE = "test_registration.py::test_successful_registration"

# Give the same test body two items so pytest runs its fixtures for each one.
REPEAT_SMOKE = """
import os
import sys
from pathlib import Path
from tempfile import gettempdir

import pytest

class RepeatSmoke:
    def __init__(self):
        self.database_paths = []

    def pytest_collection_modifyitems(self, items):
        (smoke,) = items
        items.append(pytest.Function.from_parent(
            smoke.parent, name=f"{smoke.name}_again", callobj=smoke.obj,
        ))

    def pytest_runtest_call(self):
        self.database_paths.append(os.environ.get("TICKETS_DB_PATH"))

probe = RepeatSmoke()
exit_code = pytest.main(sys.argv[1:], plugins=[probe])
if exit_code:
    raise SystemExit(exit_code)

assert len(probe.database_paths) == 2 and all(probe.database_paths), (
    "Both tests must receive a database path"
)
first, second = (Path(path).resolve() for path in probe.database_paths)
assert first != second, "Tests without overrides must receive distinct database paths"
temporary_root = Path(gettempdir()).resolve()
assert first.is_relative_to(temporary_root) and second.is_relative_to(temporary_root), (
    "Both test databases must be temporary"
)
"""


@pytest.fixture
def simulated_project(tmp_path):
    directory = tmp_path / "simulated-project"
    directory.mkdir()
    return directory


@pytest.fixture
def inherited_database(tmp_path):
    database = tmp_path / "inherited.sqlite3"
    with closing(sqlite3.connect(database)) as connection, connection:
        connection.execute(
            "CREATE TABLE users (email TEXT NOT NULL, password_hash TEXT, role TEXT NOT NULL DEFAULT 'user')"
        )
        connection.execute("INSERT INTO users (email) VALUES (?)", ("sentinel@example.com",))
    return database


def _account_emails(database):
    with closing(sqlite3.connect(f"{database.as_uri()}?mode=ro", uri=True)) as connection:
        return connection.execute("SELECT email FROM users ORDER BY email").fetchall()


def _run_pytest(working_directory, *test_nodes, inherited_database=None, repeat_smoke=False):
    env = dict(
        os.environ,
        PYTHONPATH=str(PROJECT_ROOT),
        PYTHONDONTWRITEBYTECODE="1",
        PYTHONIOENCODING="utf-8",
        PYTEST_ADDOPTS="",
    )
    if inherited_database is None:
        env.pop("TICKETS_DB_PATH", None)
    else:
        env["TICKETS_DB_PATH"] = str(inherited_database)

    invocation = ("-c", REPEAT_SMOKE) if repeat_smoke else ("-m", "pytest")
    return subprocess.run(
        [
            sys.executable, *invocation, "-q", "--tb=short", "--no-showlocals",
            "-p", "no:cacheprovider",
            "--rootdir", str(PROJECT_ROOT), "--confcutdir", str(PROJECT_ROOT),
            *(str(PROJECT_ROOT / "tests" / node) for node in test_nodes),
        ],
        cwd=working_directory,
        env=env,
        stdin=subprocess.DEVNULL,
        capture_output=True,
        encoding="utf-8",
        timeout=45,
    )


def _assert_pytest_succeeded(result):
    assert result.returncode == 0, result.stdout + result.stderr


def test_registration_smoke_leaves_inherited_database_unchanged(simulated_project, inherited_database):
    before = inherited_database.read_bytes()
    original_accounts = _account_emails(inherited_database)

    result = _run_pytest(simulated_project, REGISTRATION_SMOKE, inherited_database=inherited_database)

    _assert_pytest_succeeded(result)
    assert _account_emails(inherited_database) == original_accounts
    unchanged = inherited_database.read_bytes() == before
    assert unchanged, "The inherited database must remain byte-for-byte unchanged"


def test_registration_smoke_succeeds_on_independent_runs(simulated_project, inherited_database):
    first = _run_pytest(simulated_project, REGISTRATION_SMOKE, inherited_database=inherited_database)
    second = _run_pytest(simulated_project, REGISTRATION_SMOKE, inherited_database=inherited_database)

    _assert_pytest_succeeded(first)
    _assert_pytest_succeeded(second)


def test_tests_without_overrides_receive_distinct_temporary_paths(simulated_project):
    result = _run_pytest(simulated_project, REGISTRATION_SMOKE, repeat_smoke=True)

    _assert_pytest_succeeded(result)


def test_unset_database_path_leaves_no_database_in_working_directory(simulated_project):
    result = _run_pytest(simulated_project, REGISTRATION_SMOKE)

    _assert_pytest_succeeded(result)
    assert not (simulated_project / "tickets.sqlite3").exists(), (
        "Pytest created the fallback SQLite database in the simulated project directory"
    )


def test_explicit_database_overrides_work_for_api_and_cli_tests(simulated_project, inherited_database):
    original_accounts = _account_emails(inherited_database)
    result = _run_pytest(
        simulated_project,
        "test_registration.py::test_registration_persists_email_in_sqlite",
        "test_seed_demo.py::test_module_command_seeds_exactly_eighteen_events_without_accounts_or_sales",
        inherited_database=inherited_database,
    )

    _assert_pytest_succeeded(result)
    assert _account_emails(inherited_database) == original_accounts
