from datetime import datetime

from nightdokk.adapters.sqlite.database import Database
from nightdokk.core.queue_holds import ProviderEvidence

_RESUMES = """
    SELECT resume_at FROM sessions
    WHERE provider = ? AND state = 'paused_limit'
      AND json_extract(recovery_json, '$.limit_reset') IS NOT NULL
      AND json_extract(recovery_json, '$.problem') IS NULL
"""
_SIGNED_OUT = """
    SELECT max(finished_at) FROM sessions
    WHERE provider = ? AND state = 'failed' AND stop_kind = 'sign_in'
"""
_WORKED_SINCE = """
    SELECT EXISTS (
        SELECT 1 FROM sessions
        WHERE provider = :provider AND created_at > :signed_out_at
          AND (state IN ('completed', 'waiting_input')
               OR (state = 'paused_limit' AND json_extract(recovery_json, '$.problem') IS NULL))
    )
"""
_TRIES = """
    SELECT created_at FROM sessions
    WHERE provider = :provider AND created_at > :signed_out_at
      AND state IN ('queued', 'provisioning', 'running')
"""


class SqliteQueueEvidence:
    def __init__(self, database: Database) -> None:
        self._database = database

    def of_provider(self, provider: str) -> ProviderEvidence:
        with self._database.connect() as conn:
            resumes = _moments(conn.execute(_RESUMES, (provider,)).fetchall())
            signed_out_at = conn.execute(_SIGNED_OUT, (provider,)).fetchone()[0]
            if signed_out_at is None:
                return ProviderEvidence(resumes=resumes)
            values = {"provider": provider, "signed_out_at": signed_out_at}
            return ProviderEvidence(
                resumes=resumes,
                signed_out_at=datetime.fromisoformat(signed_out_at),
                worked_since=bool(conn.execute(_WORKED_SINCE, values).fetchone()[0]),
                tries=_moments(conn.execute(_TRIES, values).fetchall()),
            )


def _moments(rows: list[tuple[str]]) -> tuple[datetime, ...]:
    return tuple(datetime.fromisoformat(row[0]) for row in rows)
