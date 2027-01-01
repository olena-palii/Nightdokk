from collections import defaultdict
from datetime import datetime

from nightdokk.adapters.sqlite.database import Database
from nightdokk.core.queue_holds import TRY_TIME, ProviderEvidence

_ONE_SNAPSHOT = """
    WITH ending AS (
        SELECT session_id, action.kind, replace(action.created_at, '+00:00', 'Z') AS at,
               json_extract(ending_json, '$.stop') AS stop
        FROM session_actions AS action JOIN sessions ON sessions.id = session_id
        WHERE action.state = 'waiting' AND provider = :provider
    ),
    failure AS MATERIALIZED (
        SELECT max(at) AS at FROM (
            SELECT finished_at AS at FROM sessions
            WHERE provider = :provider AND state = 'failed' AND stop_kind = 'sign_in'
            UNION ALL
            SELECT at FROM ending WHERE kind = 'failure' AND stop = 'sign_in'
        )
    ),
    later AS NOT MATERIALIZED (
        SELECT id, state, created_at, started_at, finished_at, recovery_json FROM sessions
        WHERE provider = :provider AND created_at > (SELECT at FROM failure)
    )
    SELECT 'reset' AS kind, json_extract(recovery_json, '$.limit_reset') AS at FROM sessions
    WHERE provider = :provider
      AND (state = 'paused_limit' OR id IN (SELECT session_id FROM ending WHERE kind = 'pause'))
      AND json_extract(recovery_json, '$.limit_reset') IS NOT NULL
    UNION ALL
    SELECT 'signed_out', at FROM failure WHERE at IS NOT NULL
    UNION ALL
    SELECT 'worked', at FROM failure WHERE EXISTS (
        SELECT 1 FROM later
        WHERE state IN ('completed', 'waiting_input')
           OR (state = 'paused_limit'
               AND json_extract(recovery_json, '$.limit_reset') IS NOT NULL)
           OR unixepoch(finished_at) - unixepoch(started_at) >= :try_seconds
           OR EXISTS (
               SELECT 1 FROM events
               WHERE session_id = later.id
                 AND (kind IN ('tool_call', 'input_requested')
                      OR (kind = 'state_changed'
                          AND json_extract(payload_json, '$.state') = 'completed'))
           )
    )
    UNION ALL
    SELECT 'running', started_at FROM later WHERE state = 'running'
    UNION ALL
    SELECT 'starting', created_at FROM later
    WHERE state IN ('queued', 'provisioning')
       OR (state = 'paused_limit' AND json_extract(recovery_json, '$.limit_reset') IS NULL)
"""


class SqliteQueueEvidence:
    def __init__(self, database: Database) -> None:
        self._database = database

    def of_provider(self, provider: str) -> ProviderEvidence:
        values = {"provider": provider, "try_seconds": TRY_TIME.total_seconds()}
        with self._database.connect() as conn:
            rows = conn.execute(_ONE_SNAPSHOT, values).fetchall()
        found: defaultdict[str, list[datetime]] = defaultdict(list)
        for kind, at in rows:
            found[kind].append(datetime.fromisoformat(at))
        return ProviderEvidence(
            limit_resets=tuple(found["reset"]),
            signed_out_at=max(found["signed_out"], default=None),
            worked_since=bool(found["worked"]),
            running=tuple(found["running"]),
            starting=tuple(found["starting"]),
        )
