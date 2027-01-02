import json
import sqlite3
from collections.abc import Sequence
from dataclasses import asdict, astuple
from datetime import datetime
from uuid import UUID

from pydantic import AwareDatetime, TypeAdapter

from nightdokk.adapters.sqlite.database import Database
from nightdokk.core.models import (
    LimitWindow,
    TokenUsage,
)
from nightdokk.core.ports import (
    TokenCounts,
    UsageRecord,
)


def _known_total(conn: sqlite3.Connection, key: tuple[str, ...]) -> tuple[int, ...] | None:
    row = conn.execute(
        """
        SELECT input_tokens, output_tokens, cache_read_tokens, cache_write_tokens
        FROM usage_totals WHERE session_id = ? AND conversation_id = ? AND total_of = ?
        """,
        key,
    ).fetchone()
    return None if row is None else tuple(row)


def _save_total(conn: sqlite3.Connection, key: tuple[str, ...], total: tuple[int, ...]) -> None:
    conn.execute(
        """
        INSERT OR REPLACE INTO usage_totals (
            session_id, conversation_id, total_of, input_tokens, output_tokens,
            cache_read_tokens, cache_write_tokens
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
        """,
        (*key, *total),
    )


def _take_from_before_the_update(
    conn: sqlite3.Connection, key: tuple[str, ...], counts: tuple[int, ...]
) -> tuple[int, ...] | None:
    saved = _known_total(conn, key)
    if saved is None:
        return None
    taken = tuple(map(min, saved, counts))
    _save_total(conn, key, tuple(had - part for had, part in zip(saved, taken, strict=True)))
    return taken


def _add_to_total(conn: sqlite3.Connection, record: UsageRecord) -> TokenCounts:
    key = (str(record.session_id), *record.total_key)
    counts = astuple(record.counts)
    known = _known_total(conn, key)
    if known is None and record.total_key[1]:
        before = f"before update: {record.model or ''}"
        known = _take_from_before_the_update(conn, (*key[:2], before), counts)
    known = known or (0, 0, 0, 0)
    total = tuple(map(max, known, counts))
    _save_total(conn, key, total)
    return TokenCounts(*(new - old for new, old in zip(total, known, strict=True)))


class SqliteTokenUsageRepository:
    def __init__(self, database: Database) -> None:
        self._database = database

    def record_usage(self, record: UsageRecord) -> TokenUsage | None:
        if record.counts == TokenCounts(0, 0):
            return None
        with self._database.write() as conn:
            added = _add_to_total(conn, record)
            if added == TokenCounts(0, 0):
                return None
            row = conn.execute(
                """
                INSERT INTO token_usage (
                    session_id, provider, account_id, model, input_tokens, output_tokens,
                    cache_read_tokens, cache_write_tokens, recorded_at
                ) VALUES (
                    :session_id, :provider, :account_id, :model, :input_tokens, :output_tokens,
                    :cache_read_tokens, :cache_write_tokens, :recorded_at
                ) RETURNING *
                """,
                {
                    "session_id": str(record.session_id),
                    "provider": record.provider,
                    "account_id": record.account_id,
                    "model": record.model,
                    "recorded_at": record.recorded_at.isoformat(),
                    **asdict(added),
                },
            ).fetchone()
            return TokenUsage.model_validate_json(json.dumps(dict(row)))

    def usage_by_model(self, session_id: UUID) -> dict[str | None, TokenCounts]:
        with self._database.connect() as conn:
            rows = conn.execute(
                """
                SELECT model, SUM(input_tokens), SUM(output_tokens),
                    SUM(cache_read_tokens), SUM(cache_write_tokens)
                FROM token_usage WHERE session_id = ? GROUP BY model
                """,
                (str(session_id),),
            ).fetchall()
        return {
            (None if row[0] is None else str(row[0])): TokenCounts(
                int(row[1]), int(row[2]), int(row[3]), int(row[4])
            )
            for row in rows
        }


_MOMENT = TypeAdapter(AwareDatetime)
_UPSERT_LIMIT = """
    INSERT INTO limit_windows (
        provider, account_id, window_kind, remaining_pct, resets_at, source, updated_at
    ) VALUES (
        :provider, :account_id, :window_kind, :remaining_pct, :resets_at, :source,
        :updated_at
    )
    ON CONFLICT(provider, account_id, window_kind) DO UPDATE SET
        remaining_pct = excluded.remaining_pct, resets_at = excluded.resets_at,
        source = excluded.source, updated_at = excluded.updated_at
    WHERE rtrim(excluded.updated_at, 'Z') > rtrim(limit_windows.updated_at, 'Z')
       OR (excluded.updated_at = limit_windows.updated_at AND (
           excluded.source = 'rate_limit_signal'
           OR limit_windows.source != 'rate_limit_signal'
       ))
"""


class SqliteLimitRepository:
    def __init__(self, database: Database) -> None:
        self._database = database

    def upsert_limit(self, window: LimitWindow) -> None:
        with self._database.write() as conn:
            conn.execute(_UPSERT_LIMIT, window.model_dump(mode="json"))

    def replace_telemetry(
        self, provider: str, asked_at: datetime, windows: Sequence[LimitWindow]
    ) -> None:
        with self._database.write() as conn:
            conn.execute(
                """
                DELETE FROM limit_windows
                WHERE provider = ? AND source = 'provider_telemetry'
                    AND rtrim(updated_at, 'Z') < rtrim(?, 'Z')
                """,
                (provider, _MOMENT.dump_python(asked_at, mode="json")),
            )
            conn.executemany(_UPSERT_LIMIT, [window.model_dump(mode="json") for window in windows])

    def list_limits(self) -> list[LimitWindow]:
        with self._database.connect() as conn:
            rows = conn.execute(
                "SELECT * FROM limit_windows ORDER BY provider, account_id, window_kind"
            ).fetchall()
        return [LimitWindow.model_validate_json(json.dumps(dict(row))) for row in rows]
