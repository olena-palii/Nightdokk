from uuid import UUID

from nightdokk.adapters.sqlite.database import Database
from nightdokk.core.ports import VcsError
from nightdokk.core.pull_requests import RemoteError, RemoteProblem


def save_remote_problem(
    database: Database, run_id: UUID, commit: str, exc: RemoteError | VcsError
) -> None:
    problem = exc.problem if isinstance(exc, RemoteError) else RemoteProblem.LOCAL_GIT
    with database.write() as conn:
        conn.execute(
            """
            UPDATE run_pull_requests SET problem = ?, problem_message = ?
            WHERE run_id = ? AND wanted_commit = ? AND (state IS NULL OR state = 'open')
            """,
            (problem, str(exc), str(run_id), commit),
        )
