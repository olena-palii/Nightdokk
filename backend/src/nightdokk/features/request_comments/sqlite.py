from collections.abc import Sequence
from pathlib import Path
from uuid import UUID

from nightdokk.adapters.sqlite.database import Database
from nightdokk.core.request_comments import OpenComment, ToldComment
from nightdokk.features.request_comments.models import SentComment, Watched


class SqliteRunComments:
    def __init__(self, database: Database) -> None:
        self._database = database

    def has_open(self, run_id: UUID) -> bool:
        with self._database.connect() as conn:
            row = conn.execute(
                """
                SELECT MIN(settled) AS settled FROM run_comments
                WHERE run_id = ? AND state IN ('open', 'told')
                """,
                (str(run_id),),
            ).fetchone()
        return row["settled"] == 1

    def tell(self, run_id: UUID) -> list[ToldComment]:
        with self._database.write() as conn:
            conn.execute(
                "UPDATE run_comments SET state = 'told' WHERE run_id = ? AND state = 'open'",
                (str(run_id),),
            )
            rows = conn.execute(
                """
                SELECT id, place, text FROM run_comments
                WHERE run_id = ? AND state IN ('told', 'sent') ORDER BY id
                """,
                (str(run_id),),
            ).fetchall()
        return [ToldComment(row["id"], row["place"], row["text"]) for row in rows]

    def sent(self, run_id: UUID) -> None:
        with self._database.write() as conn:
            conn.execute(
                "UPDATE run_comments SET state = 'sent' WHERE run_id = ? AND state = 'told'",
                (str(run_id),),
            )


class SqliteRequestCommentsRepository:
    def __init__(self, database: Database, copies: Path) -> None:
        self._database = database
        self._copies = copies

    def watched(self) -> list[Watched]:
        with self._database.connect() as conn:
            rows = conn.execute(
                """
                SELECT q.run_id, q.number, r.project_id FROM run_pull_requests AS q
                JOIN orchestrator_runs AS r ON r.id = q.run_id
                WHERE q.state = 'open' AND q.published_at IS NOT NULL
                  AND r.state IN ('running', 'paused_limit', 'waiting_input')
                ORDER BY r.created_at, r.id
                """
            ).fetchall()
        return [
            Watched(UUID(row["run_id"]), row["number"], self._copies / row["project_id"])
            for row in rows
        ]

    def sent_ids(self, run_id: UUID) -> frozenset[str]:
        with self._database.connect() as conn:
            rows = conn.execute(
                """
                SELECT comment_id FROM run_comments
                WHERE run_id = ? AND state IN ('told', 'sent', 'answered')
                """,
                (str(run_id),),
            ).fetchall()
        return frozenset(row["comment_id"] for row in rows)

    def save_open(self, run_id: UUID, found: Sequence[OpenComment], *, settled: bool) -> None:
        with self._database.write() as conn:
            conn.execute(
                "DELETE FROM run_comments WHERE run_id = ? AND state = 'open'", (str(run_id),)
            )
            conn.executemany(
                """
                INSERT INTO run_comments
                    (run_id, comment_id, thread_id, url, place, text, settled, state)
                VALUES (?, ?, ?, ?, ?, ?, ?, 'open')
                ON CONFLICT (run_id, comment_id) DO NOTHING
                """,
                [
                    (str(run_id), one.id, one.thread, one.url, one.place, one.text, int(settled))
                    for one in found
                ],
            )

    def to_answer(self, run_id: UUID) -> list[SentComment]:
        with self._database.connect() as conn:
            rows = conn.execute(
                """
                SELECT c.id, c.comment_id, c.thread_id, c.url, s.id AS session_id
                FROM run_comments AS c
                JOIN run_pull_requests AS q ON q.run_id = c.run_id
                JOIN sessions AS s ON s.id = (
                    SELECT id FROM sessions WHERE orchestrator_run_id = c.run_id
                    ORDER BY rowid DESC LIMIT 1
                )
                WHERE c.run_id = ? AND c.state = 'sent' AND s.state = 'completed'
                  AND q.published_commit = q.wanted_commit
                  AND json_extract(s.branch_fetch_json, '$.head') = q.published_commit
                ORDER BY c.id
                """,
                (str(run_id),),
            ).fetchall()
        return [
            SentComment(
                key=row["id"],
                comment=row["comment_id"],
                thread=row["thread_id"],
                url=row["url"],
                session_id=UUID(row["session_id"]),
            )
            for row in rows
        ]

    def save_answered(self, key: int) -> None:
        with self._database.write() as conn:
            conn.execute("UPDATE run_comments SET state = 'answered' WHERE id = ?", (key,))
