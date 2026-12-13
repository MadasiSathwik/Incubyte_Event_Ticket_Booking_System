from pathlib import Path

import pytest


@pytest.fixture(autouse=True)
def isolate_tickets_database(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("TICKETS_DB_PATH", str(tmp_path / "default.sqlite3"))
