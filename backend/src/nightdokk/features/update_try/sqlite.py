import sqlite3
from contextlib import closing
from pathlib import Path

_COUNTS = {
    "projects": "SELECT count(*) FROM projects",
    "sessions": "SELECT count(*) FROM sessions",
    "orchestrator_runs": "SELECT count(*) FROM orchestrator_runs",
    "issues": "SELECT count(*) FROM issues",
    "connected_devices": "SELECT count(*) FROM connected_devices",
}


def count_rows(database: Path) -> dict[str, int]:
    if not database.exists():
        return {}
    with closing(sqlite3.connect(database)) as conn:
        names = {name for (name,) in conn.execute("SELECT name FROM sqlite_master")}
        return {
            table: conn.execute(count).fetchone()[0]
            for table, count in _COUNTS.items()
            if table in names
        }
