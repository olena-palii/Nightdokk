import json
import sqlite3
from collections.abc import Generator
from contextlib import contextmanager
from datetime import datetime
from uuid import UUID

from nightdokk.adapters.sqlite.database import Database
from nightdokk.core.endings import Closing, Ending
from nightdokk.core.models import (
    Artifact,
    DomainEvent,
    DomainEventKind,
    Session,
    TruncatedPayload,
)
from nightdokk.core.state_machine import TERMINAL_STATES, WORKING_STATES, SessionState

SESSION_COLUMNS = """
    sessions.*, EXISTS (
        SELECT 1 FROM session_actions AS a
        WHERE a.session_id = sessions.id AND a.kind = 'cancel' AND a.state = 'waiting'
    ) AS cancelling, EXISTS (
        SELECT 1 FROM session_actions AS a
        WHERE a.session_id = sessions.id AND a.kind = 'archive' AND a.state = 'waiting'
    ) AS archiving, EXISTS (
        SELECT 1 FROM session_actions AS a
        WHERE a.session_id = sessions.id AND a.ending_json IS NOT NULL AND a.state = 'waiting'
    ) AS ending
"""


def session_values(session: Session) -> dict[str, object]:
    values: dict[str, object] = session.model_dump(
        mode="json",
        exclude={
            "orchestrator",
            "paused_limit",
            "branch_fetch",
            "stop",
            "recovery",
            "cancelling",
            "archiving",
            "ending",
        },
    )
    link = session.orchestrator
    paused = session.paused_limit
    values["orchestrator_run_id"] = str(link.run_id) if link else None
    values["orchestrator_step_id"] = link.step_id if link else None
    values["resume_at"] = paused.resume_at.isoformat() if paused else None
    fetch = session.branch_fetch
    values["branch_fetch_json"] = fetch.model_dump_json() if fetch else None
    values["recovery_json"] = session.recovery.model_dump_json()
    stop = session.stop
    values["stop_kind"] = stop.kind if stop else None
    values["stop_acknowledged"] = stop is not None and stop.acknowledged
    return values


def row_to_session(row: sqlite3.Row) -> Session:
    values: dict[str, object] = dict(row)
    run_id = values.pop("orchestrator_run_id")
    step_id = values.pop("orchestrator_step_id")
    resume_at = values.pop("resume_at")
    branch_fetch = values.pop("branch_fetch_json")
    values["recovery"] = json.loads(str(values.pop("recovery_json")))
    stop_kind = values.pop("stop_kind")
    stop_acknowledged = values.pop("stop_acknowledged") == 1
    if stop_kind is not None:
        values["stop"] = {
            "number": values["stop_count"],
            "kind": stop_kind,
            "acknowledged": stop_acknowledged,
        }
    if run_id is not None or step_id is not None:
        values["orchestrator"] = {"run_id": run_id, "step_id": step_id}
    if resume_at is not None:
        values["paused_limit"] = {"resume_at": resume_at}
    if branch_fetch is not None:
        values["branch_fetch"] = json.loads(str(branch_fetch))
    values["needs_graphics"] = values["needs_graphics"] == 1
    values["pinned"] = values["pinned"] == 1
    values["cancelling"] = values["cancelling"] == 1
    values["archiving"] = values["archiving"] == 1
    values["ending"] = values["ending"] == 1
    return Session.model_validate_json(json.dumps(values))


_ONE_SESSION = f"SELECT {SESSION_COLUMNS} FROM sessions WHERE id = ?"  # noqa: S608


class SqliteSessionRepository:
    def __init__(self, database: Database) -> None:
        self._database = database

    @contextmanager
    def stream_transaction(self) -> Generator[None]:
        with self._database.write():
            yield

    def create_session(self, session: Session, tags: tuple[str, ...] = ()) -> None:
        values = session_values(session)
        columns = ", ".join(values)
        placeholders = ", ".join(f":{column}" for column in values)
        with self._database.write() as conn:
            conn.execute(f"INSERT INTO sessions ({columns}) VALUES ({placeholders})", values)  # noqa: S608
            conn.executemany(
                "INSERT OR IGNORE INTO run_tags (run_id, tag) VALUES (?, ?)",
                (
                    (str(session.orchestrator.run_id if session.orchestrator else session.id), tag)
                    for tag in dict.fromkeys(tags)
                ),
            )

    def get_session(self, session_id: UUID) -> Session:
        with self._database.connect() as conn:
            row = conn.execute(_ONE_SESSION, (str(session_id),)).fetchone()
        if row is None:
            raise LookupError(f"Session not found: {session_id}")
        return row_to_session(row)

    def update_session(self, session: Session) -> None:
        values = session_values(session)
        assignments = ", ".join(f"{column} = :{column}" for column in values if column != "id")
        with self._database.write() as conn:
            cursor = conn.execute(f"UPDATE sessions SET {assignments} WHERE id = :id", values)  # noqa: S608
            if cursor.rowcount == 0:
                raise LookupError(f"Session not found: {session.id}")

    def list_sessions(
        self,
        *,
        project_id: UUID | None = None,
        state: SessionState | None = None,
        tag: str | None = None,
    ) -> list[Session]:
        with self._database.connect() as conn:
            rows = conn.execute(
                f"""
                SELECT {SESSION_COLUMNS} FROM sessions
                WHERE (:project IS NULL OR project_id = :project)
                  AND (:state IS NULL OR state = :state)
                  AND (:tag IS NULL OR EXISTS (
                      SELECT 1 FROM run_tags
                      WHERE run_id = COALESCE(sessions.orchestrator_run_id, sessions.id)
                        AND tag = :tag
                  ))
                ORDER BY created_at, id
                """,  # noqa: S608
                {"project": str(project_id) if project_id else None, "state": state, "tag": tag},
            ).fetchall()
        return [row_to_session(row) for row in rows]

    def list_resumable_sessions(self) -> list[Session]:
        with self._database.connect() as conn:
            rows = conn.execute(
                f"""
                SELECT {SESSION_COLUMNS} FROM sessions
                WHERE state = ? AND archived_at IS NULL AND NOT archiving AND NOT cancelling
                ORDER BY created_at, id
                """,  # noqa: S608
                (SessionState.PAUSED_LIMIT,),
            ).fetchall()
        return [row_to_session(row) for row in rows]

    def list_running_sessions(self) -> list[Session]:
        with self._database.connect() as conn:
            rows = conn.execute(
                f"SELECT {SESSION_COLUMNS} FROM sessions WHERE state = 'running'"  # noqa: S608
            ).fetchall()
        return [row_to_session(row) for row in rows]

    def list_unfetched_sessions(self) -> list[Session]:
        with self._database.connect() as conn:
            rows = conn.execute(
                f"""
                SELECT {SESSION_COLUMNS} FROM sessions
                WHERE branch_fetch_json IS NULL AND NOT archiving
                  AND (archived_at IS NOT NULL OR state IN (SELECT value FROM json_each(?)))
                ORDER BY created_at, id
                """,  # noqa: S608
                (json.dumps(tuple(TERMINAL_STATES)),),
            ).fetchall()
        return [row_to_session(row) for row in rows]

    def has_working_session(self) -> bool:
        with self._database.connect() as conn:
            row = conn.execute(
                "SELECT 1 FROM sessions WHERE state IN (SELECT value FROM json_each(?)) LIMIT 1",
                (json.dumps(tuple(WORKING_STATES)),),
            ).fetchone()
        return row is not None


class SqliteActionRepository:
    def __init__(self, database: Database) -> None:
        self._database = database

    def save_closing(self, session_id: UUID, kind: Closing, at: datetime) -> None:
        with self._database.write() as conn:
            conn.execute(
                """
                UPDATE session_actions SET state = 'replaced', ended_at = ?
                WHERE session_id = ? AND state = 'waiting'
                  AND kind != 'archive' AND kind != ?
                """,
                (at.isoformat(), str(session_id), kind),
            )
            conn.execute(
                """
                INSERT INTO session_actions (session_id, kind, state, created_at)
                VALUES (?, ?, 'waiting', ?)
                """,
                (str(session_id), kind, at.isoformat()),
            )

    def save_ending(
        self, session_id: UUID, container_id: str, ending: Ending, at: datetime
    ) -> None:
        with self._database.write() as conn:
            conn.execute(
                """
                INSERT INTO session_actions
                    (session_id, kind, state, container_id, ending_json, created_at)
                VALUES (?, ?, 'waiting', ?, ?, ?)
                """,
                (
                    str(session_id),
                    ending.kind,
                    container_id,
                    ending.model_dump_json(),
                    at.isoformat(),
                ),
            )

    def waiting_ending(self, session_id: UUID) -> Ending:
        with self._database.connect() as conn:
            row = conn.execute(
                """
                SELECT ending_json FROM session_actions
                WHERE session_id = ? AND state = 'waiting' AND ending_json IS NOT NULL
                """,
                (str(session_id),),
            ).fetchone()
        if row is None:
            raise LookupError(f"Session {session_id} has no end that waits")
        return Ending.model_validate_json(str(row[0]))

    def carried_out(self, session_id: UUID, at: datetime) -> None:
        with self._database.write() as conn:
            conn.execute(
                """
                UPDATE session_actions SET state = 'carried_out', ended_at = ?
                WHERE session_id = ? AND state = 'waiting'
                """,
                (at.isoformat(), str(session_id)),
            )

    def waiting_sessions(self) -> list[UUID]:
        with self._database.connect() as conn:
            rows = conn.execute(
                """
                SELECT session_id FROM session_actions
                WHERE state = 'waiting' ORDER BY id
                """
            ).fetchall()
        return [UUID(str(row[0])) for row in rows]


class SqliteEventRepository:
    def __init__(self, database: Database) -> None:
        self._database = database

    def append_event(
        self, session_id: UUID, kind: DomainEventKind, payload_json: str, created_at: datetime
    ) -> DomainEvent:
        if len(payload_json.encode("utf-8")) > 8192:
            payload_json = TruncatedPayload().model_dump_json()
        with self._database.write() as conn:
            row = conn.execute(
                """
                INSERT INTO events (session_id, kind, payload_json, created_at)
                VALUES (?, ?, ?, ?) RETURNING *
                """,
                (str(session_id), kind, payload_json, created_at.isoformat()),
            ).fetchone()
            return DomainEvent.model_validate_json(json.dumps(dict(row)))

    def claim_network_report(self, session_id: UUID, container_id: str) -> bool:
        with self._database.write() as conn:
            claimed = conn.execute(
                "INSERT OR IGNORE INTO network_reports (container_id, session_id) VALUES (?, ?)",
                (container_id, str(session_id)),
            )
            return claimed.rowcount == 1

    def count_events(self, session_id: UUID) -> int:
        with self._database.connect() as conn:
            row = conn.execute(
                "SELECT COUNT(*) FROM events WHERE session_id = ?", (str(session_id),)
            ).fetchone()
        return int(row[0])

    def list_events(
        self, session_id: UUID, *, after_id: int = 0, kind: DomainEventKind | None = None
    ) -> list[DomainEvent]:
        with self._database.connect() as conn:
            rows = conn.execute(
                """
                SELECT * FROM events
                WHERE session_id = ? AND id > ? AND kind = COALESCE(?, kind)
                ORDER BY id
                """,
                (str(session_id), after_id, kind),
            ).fetchall()
        return [DomainEvent.model_validate_json(json.dumps(dict(row))) for row in rows]


class SqliteArtifactRepository:
    def __init__(self, database: Database) -> None:
        self._database = database

    def add_artifact(self, artifact: Artifact) -> None:
        with self._database.write() as conn:
            conn.execute(
                """
                INSERT INTO artifacts (
                    id, session_id, direction, relative_path, mime_type, size_bytes, created_at
                ) VALUES (
                    :id, :session_id, :direction, :relative_path, :mime_type, :size_bytes,
                    :created_at
                )
                """,
                artifact.model_dump(mode="json"),
            )

    def list_artifacts(self, session_id: UUID) -> list[Artifact]:
        with self._database.connect() as conn:
            rows = conn.execute(
                "SELECT * FROM artifacts WHERE session_id = ? ORDER BY created_at, id",
                (str(session_id),),
            ).fetchall()
        return [Artifact.model_validate_json(json.dumps(dict(row))) for row in rows]
