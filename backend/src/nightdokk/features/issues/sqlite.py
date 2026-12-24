import sqlite3
from datetime import datetime
from uuid import UUID

from nightdokk.adapters.sqlite.database import Database
from nightdokk.features.issues.models import Decision, Issue


def _decision(row: sqlite3.Row) -> Decision | None:
    if row["decision"] is None:
        return None
    useful = None if row["useful"] is None else bool(row["useful"])
    return Decision(kind=row["decision"], reason=row["decision_reason"], useful=useful)


def _issue(row: sqlite3.Row, tags: tuple[str, ...]) -> Issue:
    return Issue(
        id=UUID(row["id"]),
        run_id=UUID(row["run_id"]),
        source=row["source"],
        found_by=row["found_by"],
        title=row["title"],
        details=row["details"],
        priority=row["priority"],
        tags=tags,
        decision=_decision(row),
        process_cause=row["process_cause"],
        created_at=datetime.fromisoformat(row["created_at"]),
    )


def _tags(conn: sqlite3.Connection, issue_id: str) -> tuple[str, ...]:
    rows = conn.execute(
        "SELECT tag FROM issue_tags WHERE issue_id = ? ORDER BY rowid", (issue_id,)
    ).fetchall()
    return tuple(row["tag"] for row in rows)


class SqliteIssueRepository:
    def __init__(self, database: Database) -> None:
        self._database = database

    def run_exists(self, run_id: UUID) -> bool:
        with self._database.connect() as conn:
            row = conn.execute(
                "SELECT 1 FROM orchestrator_runs WHERE id = ?", (str(run_id),)
            ).fetchone()
        return row is not None

    def list_for_run(self, run_id: UUID) -> list[Issue]:
        with self._database.connect() as conn:
            rows = conn.execute(
                "SELECT * FROM issues WHERE run_id = ? ORDER BY created_at, rowid",
                (str(run_id),),
            ).fetchall()
            return [_issue(row, _tags(conn, row["id"])) for row in rows]

    def add(self, issue: Issue) -> None:
        with self._database.write() as conn:
            conn.execute(
                """
                INSERT INTO issues (
                    id, run_id, source, found_by, title, details, priority, process_cause,
                    created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    str(issue.id),
                    str(issue.run_id),
                    issue.source,
                    issue.found_by,
                    issue.title,
                    issue.details,
                    issue.priority,
                    issue.process_cause,
                    issue.created_at.isoformat(),
                ),
            )
            conn.executemany(
                "INSERT INTO issue_tags (issue_id, tag) VALUES (?, ?)",
                [(str(issue.id), tag) for tag in issue.tags],
            )

    def set_decision(self, issue_id: UUID, decision: Decision) -> Issue | None:
        with self._database.write() as conn:
            updated = conn.execute(
                "UPDATE issues SET decision = ?, decision_reason = ?, useful = ? WHERE id = ?",
                (
                    decision.kind,
                    decision.reason,
                    None if decision.useful is None else int(decision.useful),
                    str(issue_id),
                ),
            ).rowcount
            if updated == 0:
                return None
            row = conn.execute("SELECT * FROM issues WHERE id = ?", (str(issue_id),)).fetchone()
            return _issue(row, _tags(conn, row["id"]))
