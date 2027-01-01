from collections import defaultdict
from datetime import datetime

from nightdokk.adapters.sqlite.database import Database
from nightdokk.core.queue_holds import ProviderEvidence

_ONE_SNAPSHOT = """
    WITH known AS (
        SELECT sessions.*, action.kind AS ending,
               replace(action.created_at, '+00:00', 'Z') AS ending_at,
               json_extract(action.ending_json, '$.stop') AS ending_stop,
               json_extract(recovery_json, '$.limit_reset') AS limit_reset
        FROM sessions
        LEFT JOIN session_actions AS action
          ON action.session_id = sessions.id AND action.state = 'waiting'
        WHERE provider = ?
    ),
    failure AS (
        SELECT max(at) AS at FROM (
            SELECT finished_at AS at FROM known WHERE state = 'failed' AND stop_kind = 'sign_in'
            UNION ALL
            SELECT ending_at FROM known WHERE ending = 'failure' AND ending_stop = 'sign_in'
        )
    ),
    later AS (SELECT known.* FROM known JOIN failure ON known.created_at > failure.at)
    SELECT 'reset' AS kind, limit_reset AS at FROM known
    WHERE limit_reset IS NOT NULL AND (state = 'paused_limit' OR ending = 'pause')
    UNION ALL
    SELECT 'signed_out', at FROM failure WHERE at IS NOT NULL
    UNION ALL
    SELECT 'worked', created_at FROM later
    WHERE state IN ('completed', 'waiting_input')
       OR (state = 'paused_limit' AND limit_reset IS NOT NULL)
    UNION ALL
    SELECT 'running', started_at FROM later WHERE state = 'running'
    UNION ALL
    SELECT 'starting', created_at FROM later
    WHERE state IN ('queued', 'provisioning')
       OR (state = 'paused_limit' AND limit_reset IS NULL)
"""


class SqliteQueueEvidence:
    def __init__(self, database: Database) -> None:
        self._database = database

    def of_provider(self, provider: str) -> ProviderEvidence:
        with self._database.connect() as conn:
            rows = conn.execute(_ONE_SNAPSHOT, (provider,)).fetchall()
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
