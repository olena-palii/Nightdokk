from collections.abc import Callable
from datetime import datetime
from uuid import UUID

from nightdokk.adapters.sqlite.database import Database
from nightdokk.core.sign_ins import SignIn, StartAnswer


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
                ON CONFLICT (session_id) DO UPDATE SET number = excluded.number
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
            if not known.is_signed_out:
                return StartAnswer.MAY_START
            if not known.may_try:
                return StartAnswer.NEEDS_SIGN_IN
            if session_id is None:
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
                  AND (EXISTS (SELECT 1 FROM sessions WHERE id = :session) OR NOT EXISTS (
                      SELECT 1 FROM sessions
                      WHERE provider = :provider AND state = 'paused_limit'
                        AND archived_at IS NULL AND NOT EXISTS (
                            SELECT 1 FROM session_actions AS a
                            WHERE a.session_id = sessions.id AND a.state = 'waiting'
                              AND a.kind IN ('cancel', 'archive')
                        )
                        AND julianday(resume_at) <= julianday(:now)
                  ))
                """,
                {"session": str(session_id), "provider": provider, "now": now().isoformat()},
            )
            return StartAnswer.MAY_START if claimed.rowcount else StartAnswer.AFTER_THE_TRY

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
