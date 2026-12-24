import json
from datetime import datetime
from uuid import UUID

from nightdokk.adapters.sqlite.database import Database
from nightdokk.core.state_machine import SessionState
from nightdokk.features.analytics.models import TaggedSessionUsage


class SqliteAnalyticsRepository:
    def __init__(self, database: Database) -> None:
        self._database = database

    def list_tags(self) -> list[str]:
        with self._database.connect() as conn:
            rows = conn.execute("SELECT DISTINCT tag FROM run_tags ORDER BY tag").fetchall()
        return [str(row["tag"]) for row in rows]

    def tagged_usage(self, tags: tuple[str, ...]) -> list[TaggedSessionUsage]:
        with self._database.connect() as conn:
            rows = conn.execute(
                """
                SELECT rt.tag, s.snapshot_id, s.state, s.started_at, s.finished_at,
                       COALESCE(SUM(t.input_tokens), 0) AS input_tokens,
                       COALESCE(SUM(t.output_tokens), 0) AS output_tokens
                FROM run_tags AS rt
                JOIN sessions AS s ON COALESCE(s.orchestrator_run_id, s.id) = rt.run_id
                LEFT JOIN token_usage AS t ON t.session_id = s.id
                WHERE rt.tag IN (SELECT value FROM json_each(?))
                GROUP BY rt.tag, s.id
                """,
                (json.dumps(tags),),
            ).fetchall()
        result: list[TaggedSessionUsage] = []
        for row in rows:
            started_at: str | None = row["started_at"]
            finished_at: str | None = row["finished_at"]
            duration = (
                (
                    datetime.fromisoformat(finished_at) - datetime.fromisoformat(started_at)
                ).total_seconds()
                if started_at is not None and finished_at is not None
                else None
            )
            result.append(
                TaggedSessionUsage(
                    tag=str(row["tag"]),
                    snapshot_id=UUID(str(row["snapshot_id"])),
                    completed=row["state"] == SessionState.COMPLETED,
                    duration_seconds=duration,
                    input_tokens=int(row["input_tokens"]),
                    output_tokens=int(row["output_tokens"]),
                )
            )
        return result
