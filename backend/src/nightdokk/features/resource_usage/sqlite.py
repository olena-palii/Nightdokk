from uuid import UUID

from nightdokk.adapters.sqlite.database import Database
from nightdokk.features.resource_usage.models import ContainerLoad


class SqliteResourceUsageRepository:
    def __init__(self, database: Database) -> None:
        self._database = database

    def raise_peaks(self, loads: dict[UUID, ContainerLoad]) -> None:
        with self._database.write() as conn:
            conn.executemany(
                """
                INSERT INTO session_resource_usage (session_id, cpu_peak, memory_peak_bytes)
                SELECT id, ?, ? FROM sessions WHERE id = ?
                ON CONFLICT(session_id) DO UPDATE SET
                    cpu_peak = MAX(
                        COALESCE(cpu_peak, excluded.cpu_peak),
                        COALESCE(excluded.cpu_peak, cpu_peak)
                    ),
                    memory_peak_bytes = MAX(memory_peak_bytes, excluded.memory_peak_bytes)
                """,
                [
                    (load.cpu, load.memory_bytes, str(session_id))
                    for session_id, load in loads.items()
                ],
            )

    def run_peaks(self, run_id: UUID) -> dict[UUID, ContainerLoad] | None:
        with self._database.connect() as conn:
            rows = conn.execute(
                """
                SELECT s.id, u.cpu_peak, u.memory_peak_bytes
                FROM sessions AS s
                LEFT JOIN session_resource_usage AS u ON u.session_id = s.id
                WHERE s.orchestrator_run_id = :run
                    OR (s.id = :run AND s.orchestrator_run_id IS NULL)
                ORDER BY s.created_at, s.id
                """,
                {"run": str(run_id)},
            ).fetchall()
            empty_run = conn.execute(
                "SELECT 1 FROM orchestrator_runs WHERE id = ?", (str(run_id),)
            ).fetchone()
        if not rows and empty_run is None:
            return None
        return {
            UUID(row["id"]): ContainerLoad(row["cpu_peak"], row["memory_peak_bytes"])
            for row in rows
        }
