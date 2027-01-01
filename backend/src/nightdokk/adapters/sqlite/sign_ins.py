import json
from collections.abc import Callable
from datetime import datetime
from sqlite3 import Connection
from uuid import UUID

from nightdokk.adapters.sqlite.database import Database
from nightdokk.core.sign_ins import SignIn, StartAnswer
from nightdokk.core.start_pace import StartPace


class SqliteSignInRepository:
    def __init__(self, database: Database) -> None:
        self._database = database

    def get_sign_in(self, provider: str) -> SignIn:
        with self._database.connect() as conn:
            row = conn.execute(
                "SELECT shown_by, works, signed_in_at FROM provider_sign_ins WHERE provider = ?",
                (provider,),
            ).fetchone()
        if row is None:
            return SignIn(provider=provider)
        works = None if row["works"] is None else row["works"] == 1
        return SignIn(
            provider=provider,
            shown_by=row["shown_by"],
            works=works,
            signed_in_at=row["signed_in_at"],
        )

    def note_start(self, session_id: UUID, provider: str) -> None:
        with self._database.write() as conn:
            number = conn.execute(
                """
                INSERT INTO provider_sign_ins (provider, counter) VALUES (?, 1)
                ON CONFLICT (provider) DO UPDATE SET counter = counter + 1
                RETURNING counter
                """,
                (provider,),
            ).fetchone()[0]
            conn.execute(
                """
                INSERT INTO agent_starts (session_id, number) VALUES (?, ?)
                ON CONFLICT (session_id) DO UPDATE
                SET number = excluded.number, has_worked = 0
                """,
                (str(session_id), number),
            )

    def note_shown(self, session_id: UUID, provider: str, works: bool) -> None:
        with self._database.write() as conn:
            conn.execute(
                "INSERT OR IGNORE INTO provider_sign_ins (provider) VALUES (?)", (provider,)
            )
            conn.execute(
                """
                UPDATE provider_sign_ins SET shown_by = agent.number, works = :works
                FROM (SELECT COALESCE(
                    (SELECT number FROM agent_starts WHERE session_id = :session), 0
                ) AS number) AS agent
                WHERE provider = :provider AND shown_by <= agent.number
                  AND (shown_by != agent.number OR works IS NOT :works)
                """,
                {"works": int(works), "session": str(session_id), "provider": provider},
            )
            conn.execute(
                """
                UPDATE provider_sign_ins SET try_session_id = NULL
                WHERE provider = :provider AND try_session_id IS NOT NULL
                  AND (try_session_id = :session OR (works = 1 AND shown_by = (
                      SELECT number FROM agent_starts WHERE session_id = :session
                  )))
                """,
                {"session": str(session_id), "provider": provider},
            )

    def answer_start(
        self, provider: str, session_id: UUID | None, now: Callable[[], datetime]
    ) -> StartAnswer:
        with self._database.write() as conn:
            known = self.get_sign_in(provider)
            moment = now()
            if not known.may_try:
                return StartAnswer.NEEDS_SIGN_IN
            if not self._overload_allows(conn, provider, session_id, moment):
                return StartAnswer.AFTER_AN_OVERLOAD
            if not known.is_signed_out:
                return StartAnswer.MAY_START
            if session_id is None:
                return StartAnswer.AFTER_THE_TRY
            if not self._may_go_first(conn, provider, session_id, moment):
                return StartAnswer.AFTER_THE_TRY
            claimed = conn.execute(
                """
                UPDATE provider_sign_ins SET try_session_id = :session
                WHERE provider = :provider
                  AND NOT EXISTS (
                      SELECT 1 FROM sessions
                      WHERE id = try_session_id AND id != :session AND archived_at IS NULL
                        AND state NOT IN ('completed', 'failed', 'cancelled')
                  )
                """,
                {"session": str(session_id), "provider": provider},
            )
            return StartAnswer.MAY_START if claimed.rowcount else StartAnswer.AFTER_THE_TRY

    def get_pace(self, provider: str) -> StartPace:
        with self._database.connect() as conn:
            return self._pace(conn, provider)

    def note_held_start(
        self, session_id: UUID, provider: str, now: Callable[[], datetime]
    ) -> StartAnswer:
        with self._database.write():
            answer = self.answer_start(provider, session_id, now)
            if answer == StartAnswer.MAY_START:
                self.note_start(session_id, provider)
            return answer

    def _overload_allows(
        self, conn: Connection, provider: str, session_id: UUID | None, now: datetime
    ) -> bool:
        pace = self._pace(conn, provider)
        if pace.is_usual(now):
            return True
        if session_id is None or not self._may_go_first(conn, provider, session_id, now):
            return False
        starting = conn.execute(
            """
            SELECT COUNT(*) FROM sessions
            LEFT JOIN agent_starts ON agent_starts.session_id = sessions.id
            WHERE provider = ? AND state IN ('provisioning', 'running')
              AND archived_at IS NULL AND id != ? AND COALESCE(has_worked, 0) = 0
            """,
            (provider, str(session_id)),
        ).fetchone()[0]
        return pace.has_room(starting, now)

    def _may_go_first(
        self, conn: Connection, provider: str, session_id: UUID, now: datetime
    ) -> bool:
        row = conn.execute(
            """
            SELECT EXISTS (SELECT 1 FROM sessions WHERE id = :session) OR NOT EXISTS (
                SELECT 1 FROM sessions
                WHERE provider = :provider AND state = 'paused_limit'
                  AND archived_at IS NULL AND NOT EXISTS (
                      SELECT 1 FROM session_actions AS a
                      WHERE a.session_id = sessions.id AND a.state = 'waiting'
                        AND a.kind IN ('cancel', 'archive')
                  )
                  AND julianday(resume_at) <= julianday(:now)
            )
            """,
            {"session": str(session_id), "provider": provider, "now": now.isoformat()},
        ).fetchone()
        return bool(row[0])

    def _pace(self, conn: Connection, provider: str) -> StartPace:
        row = conn.execute(
            """
            SELECT fewer, lowered_at, worked, overloaded_at
            FROM provider_sign_ins WHERE provider = ?
            """,
            (provider,),
        ).fetchone()
        return StartPace() if row is None else StartPace.model_validate_json(json.dumps(dict(row)))

    def _save_pace(self, conn: Connection, provider: str, pace: StartPace) -> None:
        conn.execute(
            """
            UPDATE provider_sign_ins
            SET fewer = :fewer, lowered_at = :lowered_at, worked = :worked,
                overloaded_at = :overloaded_at
            WHERE provider = :provider
            """,
            {**pace.model_dump(mode="json"), "provider": provider},
        )

    def note_overload(self, session_id: UUID, provider: str, now: datetime) -> None:
        with self._database.write() as conn:
            row = conn.execute(
                """
                SELECT number, counter FROM agent_starts, provider_sign_ins
                WHERE session_id = ? AND provider = ?
                """,
                (str(session_id), provider),
            ).fetchone()
            if row is not None:
                pace = self._pace(conn, provider)
                lowered = pace.after_overload(row["number"], row["counter"], now)
                self._save_pace(conn, provider, lowered)

    def note_work(self, session_id: UUID, provider: str) -> None:
        with self._database.write() as conn:
            row = conn.execute(
                """
                UPDATE agent_starts SET has_worked = 1
                WHERE session_id = ? AND has_worked = 0 RETURNING number
                """,
                (str(session_id),),
            ).fetchone()
            if row is not None:
                pace = self._pace(conn, provider)
                raised = pace.after_working_start(row["number"])
                if raised != pace:
                    self._save_pace(conn, provider, raised)

    def note_sign_in(self, provider: str) -> None:
        with self._database.write() as conn:
            conn.execute(
                """
                UPDATE provider_sign_ins SET counter = counter + 1, signed_in_at = counter + 1
                WHERE provider = ?
                """,
                (provider,),
            )

    def note_mark(self, provider: str, mark: str) -> None:
        with self._database.write() as conn:
            conn.execute(
                "INSERT OR IGNORE INTO provider_sign_ins (provider) VALUES (?)", (provider,)
            )
            conn.execute(
                """
                UPDATE provider_sign_ins
                SET counter = counter + 1, signed_in_at = counter + 1, seen_mark = :mark
                WHERE provider = :provider AND seen_mark IS NOT :mark
                """,
                {"provider": provider, "mark": mark},
            )
