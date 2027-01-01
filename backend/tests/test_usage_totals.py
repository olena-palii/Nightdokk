import json
from collections.abc import Callable
from datetime import timedelta

import pytest

from demo.fakes import FakeProvider
from nightdokk.adapters.providers.antigravity import AntigravityProvider
from nightdokk.adapters.providers.claude import ClaudeProvider
from nightdokk.adapters.providers.codex import CodexProvider
from nightdokk.adapters.sqlite.database import Database, migration_directories, migration_files
from nightdokk.adapters.sqlite.usage import SqliteTokenUsageRepository
from nightdokk.app.stream_files import OutputLimits
from nightdokk.core.models import Session
from nightdokk.core.ports import ProviderEvent, TokenCounts, UsageRecord
from nightdokk.core.state_machine import SessionState
from support import Lifecycle, after_a_restart, open_question


def _claude(total: int, **result: object) -> list[str]:
    usage = {
        "inputTokens": total,
        "outputTokens": 0,
        "cacheReadInputTokens": 0,
        "cacheCreationInputTokens": 0,
    }
    line = {"type": "result", "subtype": "success", "is_error": False, "result": "?"}
    return [
        '{"type":"system","subtype":"init","session_id":"c1"}\n',
        json.dumps(line | {"modelUsage": {"claude-sonnet-5-6": usage}} | result) + "\n",
    ]


def _codex(total: int) -> list[str]:
    usage = {"input_tokens": total, "output_tokens": 0, "cached_input_tokens": 0}
    return [
        '{"type":"thread.started","thread_id":"c1"}\n',
        json.dumps({"type": "turn.completed", "usage": usage}) + "\n",
    ]


def _antigravity(total: int) -> list[str]:
    result = {"status": "SUCCESS", "usage": {"input_tokens": total, "output_tokens": 0}}
    return [
        '{"event":"init","conversation_id":"c1"}\n',
        json.dumps({"event": "result", "result": result}) + "\n",
    ]


def _recorded(database: Database, session: Session) -> int:
    counts = SqliteTokenUsageRepository(database).usage_by_model(session.id)
    return sum(model.input_tokens for model in counts.values())


def test_a_resumed_conversation_is_counted_once(
    lifecycle: Lifecycle,
    stored_session: tuple[Database, Session],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    claude = ClaudeProvider("claude")

    def read(_: FakeProvider, line: str) -> tuple[ProviderEvent, ...]:
        return claude.parse_stream_line(line)

    def never_full(*_: object, **__: object) -> bool:
        return False

    monkeypatch.setattr(FakeProvider, "parse_stream_line", read)
    monkeypatch.setattr(OutputLimits, "is_full", never_full)
    service, session, execution, clock, _ = lifecycle
    database = stored_session[0]

    execution.lines = _claude(100, stop_reason="refusal")
    service.start(session, "hello")
    service.consume_logs(session.id)
    assert _recorded(database, session) == 100

    service = after_a_restart(service, database)
    execution.lines = _claude(
        250, is_error=True, subtype="error_during_execution", api_error_status=500
    )
    service.reply(session.id, open_question(service, session.id), "go on")
    service.consume_logs(session.id)
    assert _recorded(database, session) == 250

    clock.offset += timedelta(days=1)
    execution.lines = _claude(400)
    service.resume_limit(session.id)
    service.consume_logs(session.id)
    assert _recorded(database, session) == 400


@pytest.mark.parametrize(
    ("provider", "turn"),
    [
        (ClaudeProvider("claude"), _claude),
        (CodexProvider("codex"), _codex),
        (AntigravityProvider("agy"), _antigravity),
    ],
)
def test_every_provider_reports_the_total_of_its_conversation(
    provider: ClaudeProvider | CodexProvider | AntigravityProvider,
    turn: Callable[[int], list[str]],
    stored_session: tuple[Database, Session],
) -> None:
    database, session = stored_session
    usage = SqliteTokenUsageRepository(database)
    for total in (100, 200, 300):
        for line in turn(total):
            for event in provider.parse_stream_line(line):
                if event.kind == "token_usage":
                    usage.record_usage(
                        UsageRecord(
                            session.id,
                            "p",
                            "default",
                            event.model,
                            event.counts,
                            session.created_at,
                            ("c1", event.total_of),
                        )
                    )
    assert _recorded(database, session) == 300


def test_a_conversation_saved_before_the_update_goes_on_from_its_latest_report(
    stored_session: tuple[Database, Session],
) -> None:
    database, session = stored_session
    (migration,) = [
        path for path in migration_files(migration_directories()) if "usage_totals" in path.name
    ]
    with database.write() as conn:
        conn.execute("DROP TABLE usage_totals")
        conn.execute("UPDATE sessions SET provider_session_id = 'c1'")
        conn.executemany(
            "INSERT INTO token_usage (session_id, provider, model, input_tokens, recorded_at) "
            "VALUES (?, 'claude', ?, ?, ?)",
            [
                (str(session.id), "haiku", 500, "2026-12-01T00:00:00+00:00"),
                (str(session.id), "opus", 1000, "2026-12-01T00:00:00+00:00"),
                (str(session.id), "opus", 40, "2026-12-01T23:59:59.800000+00:00"),
                (str(session.id), "opus", 250, "2026-12-02T00:00:00.100000+00:00"),
                (str(session.id), "opus", 100, "2026-12-02T00:00:00.200000+00:00"),
                (str(session.id), "opus", 0, "2026-12-03T00:00:00+00:00"),
            ],
        )
    with database.write() as conn:
        conn.execute(
            "INSERT INTO events (session_id, kind, payload_json, created_at) "
            "VALUES (?, 'state_changed', '{\"state\":\"running\"}', '2026-12-02T00:00:00+00:00')",
            (str(session.id),),
        )
    with database.connect() as conn:
        conn.executescript(migration.read_text(encoding="utf-8"))
    usage = SqliteTokenUsageRepository(database)
    for name, total in (("opus[1m]", 0), ("opus", 300), ("opus[1m]", 150), ("opus[1m]", 180)):
        usage.record_usage(
            UsageRecord(
                session.id,
                "claude",
                "default",
                "opus",
                TokenCounts(total, 0),
                session.created_at,
                ("c1", name),
            )
        )
    usage.record_usage(
        UsageRecord(
            session.id,
            "claude",
            "default",
            "haiku",
            TokenCounts(70, 0),
            session.created_at,
            ("c1", "haiku"),
        )
    )
    assert _recorded(database, session) == 500 + 70 + 1000 + 40 + 250 + 100 + (300 + 180) - (
        250 + 100
    )


def test_a_reply_that_clears_the_conversation_ends_the_session(
    lifecycle: Lifecycle,
    stored_session: tuple[Database, Session],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    claude = ClaudeProvider("claude")

    def read(_: FakeProvider, line: str) -> tuple[ProviderEvent, ...]:
        return claude.parse_stream_line(line)

    def never_full(*_: object, **__: object) -> bool:
        return False

    monkeypatch.setattr(FakeProvider, "parse_stream_line", read)
    monkeypatch.setattr(OutputLimits, "is_full", never_full)
    service, session, execution, _, _ = lifecycle
    execution.lines = _claude(100, stop_reason="refusal")
    service.start(session, "hello")
    service.consume_logs(session.id)

    execution.lines = [
        '{"type":"conversation_reset","new_conversation_id":"c2"}\n',
        '{"type":"system","subtype":"init","session_id":"c2"}\n',
        '{"type":"result","subtype":"success","is_error":false,"num_turns":0,"result":""}\n',
    ]
    service.reply(session.id, open_question(service, session.id), "/clear")
    service.consume_logs(session.id)

    assert service.get_session(session.id).state is SessionState.FAILED
    assert _recorded(stored_session[0], session) == 100


def test_only_the_last_row_of_codex_is_taken_as_its_total(
    stored_session: tuple[Database, Session],
) -> None:
    database, session = stored_session
    (migration,) = [
        path for path in migration_files(migration_directories()) if "usage_totals" in path.name
    ]
    with database.write() as conn:
        conn.execute("DROP TABLE usage_totals")
        conn.execute("UPDATE sessions SET provider_session_id = 'c1'")
        conn.executemany(
            "INSERT INTO token_usage (session_id, provider, input_tokens, recorded_at) "
            "VALUES (?, 'codex', ?, ?)",
            [
                (str(session.id), 100, "2026-12-01T00:00:00+00:00"),
                (str(session.id), 150, "2026-12-01T00:00:00.500000+00:00"),
            ],
        )
    with database.connect() as conn:
        conn.executescript(migration.read_text(encoding="utf-8"))
    SqliteTokenUsageRepository(database).record_usage(
        UsageRecord(
            session.id,
            "codex",
            "default",
            None,
            TokenCounts(200, 0),
            session.created_at,
            ("c1", ""),
        )
    )
    assert _recorded(database, session) == 100 + 150 + 50


def test_claude_keeps_its_last_report_when_retention_removed_the_start_of_the_run(
    stored_session: tuple[Database, Session],
) -> None:
    database, session = stored_session
    (migration,) = [
        path for path in migration_files(migration_directories()) if "usage_totals" in path.name
    ]
    with database.write() as conn:
        conn.execute("DROP TABLE usage_totals")
        conn.executemany(
            "INSERT INTO token_usage (session_id, provider, model, input_tokens, recorded_at) "
            "VALUES (?, 'claude', ?, ?, ?)",
            [
                (str(session.id), "opus", 100, "2026-12-01T00:00:00+00:00"),
                (str(session.id), "opus", 150, "2026-12-01T00:00:00.500000+00:00"),
                (str(session.id), "haiku", 20, "2026-12-01T00:00:00.505000+00:00"),
            ],
        )
    with database.connect() as conn:
        conn.executescript(migration.read_text(encoding="utf-8"))
        saved = conn.execute(
            "SELECT total_of, input_tokens FROM usage_totals ORDER BY 1"
        ).fetchall()
    assert [tuple(row) for row in saved] == [
        ("before update: haiku", 20),
        ("before update: opus", 150),
    ]
