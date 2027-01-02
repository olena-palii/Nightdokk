from datetime import datetime, timedelta

import pytest

from demo.fakes import NOW
from nightdokk.adapters.sqlite.database import Database
from nightdokk.adapters.sqlite.usage import SqliteLimitRepository
from nightdokk.core.models import LimitWindow, Recovery, ResumeProblem, Session
from nightdokk.core.state_machine import SessionState
from support import Lifecycle, open_question


def _hit(lifecycle: Lifecycle, *lines: str) -> SessionState:
    service, session, execution, _, _ = lifecycle
    execution.lines = ["id\n", *(f"{line}\n" for line in lines)]
    return service.consume_logs(session.id).state


def _held_for(lifecycle: Lifecycle) -> timedelta:
    service, session, _, clock, _ = lifecycle
    paused = service.get_session(session.id).paused_limit
    assert paused is not None
    return paused.resume_at - NOW - clock.offset


def _use_up(database: Database, resets_at: datetime) -> None:
    SqliteLimitRepository(database).upsert_limit(
        LimitWindow(
            provider="codex",
            account_id="default",
            window_kind="7d",
            remaining_pct=0.0,
            resets_at=resets_at,
            source="rate_limit_signal",
            updated_at=NOW,
        )
    )


def _resume(lifecycle: Lifecycle) -> None:
    service, session, _, clock, _ = lifecycle
    clock.offset += _held_for(lifecycle)
    assert service.resume_limit(session.id).state is SessionState.RUNNING


def test_a_transient_error_is_retried_three_times_with_a_growing_delay(
    lifecycle: Lifecycle,
) -> None:
    service, session, *_ = lifecycle
    service.start(session, "hello")
    delays: list[timedelta] = []
    for _ in range(3):
        assert _hit(lifecycle, "flaky") is SessionState.PAUSED_LIMIT
        delays.append(_held_for(lifecycle))
        _resume(lifecycle)
    assert delays == [timedelta(seconds=10), timedelta(seconds=30), timedelta(seconds=90)]
    assert _hit(lifecycle, "flaky") is SessionState.FAILED
    failed = service.get_session(session.id)
    assert failed.stop is None
    assert failed.error_message == "The provider failed 4 times: Overloaded"


def test_a_turn_limit_continues_once(lifecycle: Lifecycle) -> None:
    service, session, *_ = lifecycle
    service.start(session, "hello")
    assert _hit(lifecycle, "turns") is SessionState.PAUSED_LIMIT
    assert _held_for(lifecycle) == timedelta()
    _resume(lifecycle)
    assert _hit(lifecycle, "turns") is SessionState.FAILED


def test_a_reply_gives_a_new_turn_its_retries_back(lifecycle: Lifecycle) -> None:
    service, session, *_ = lifecycle
    service.start(session, "hello")
    for _ in range(3):
        _hit(lifecycle, "flaky")
        _resume(lifecycle)
    assert _hit(lifecycle, "wait") is SessionState.WAITING_INPUT
    service.reply(session.id, open_question(service, session.id), "go on")
    assert _hit(lifecycle, "flaky") is SessionState.PAUSED_LIMIT


@pytest.mark.parametrize("line", ["unknown reset", "quota"])
def test_an_unknown_reset_is_tried_every_hour_and_never_fails(
    lifecycle: Lifecycle, line: str
) -> None:
    service, session, *_ = lifecycle
    service.start(session, "hello")
    assert _hit(lifecycle, "unknown reset") is SessionState.PAUSED_LIMIT
    for _ in range(2):
        assert _held_for(lifecycle) == timedelta(hours=1)
        _resume(lifecycle)
        assert _hit(lifecycle, line) is SessionState.PAUSED_LIMIT


@pytest.mark.parametrize(
    ("line", "windows"), [("quota", ["5h"]), ("week used up", ["7d"]), ("model used up", [])]
)
def test_a_refusal_is_saved_for_the_window_that_is_used_up(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session], line: str, windows: list[str]
) -> None:
    service, session, *_ = lifecycle
    service.start(session, "hello")
    assert _hit(lifecycle, line) is SessionState.PAUSED_LIMIT
    assert _held_for(lifecycle) >= timedelta(minutes=6)
    saved = SqliteLimitRepository(stored_session[0]).list_limits()
    assert [(window.window_kind, window.remaining_pct) for window in saved] == [
        (window, 0.0) for window in windows
    ]


def test_hourly_tries_end_when_the_reset_becomes_known(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session]
) -> None:
    service, session, *_ = lifecycle
    service.start(session, "hello")
    _hit(lifecycle, "unknown reset")
    _resume(lifecycle)
    _use_up(stored_session[0], NOW + timedelta(hours=4))
    assert _hit(lifecycle, "unknown reset") is SessionState.PAUSED_LIMIT
    assert _held_for(lifecycle) == timedelta(hours=3, minutes=1)
    _resume(lifecycle)
    assert _hit(lifecycle, "quota") is SessionState.FAILED


def test_a_known_reset_that_did_not_help_is_followed_by_hourly_tries(
    lifecycle: Lifecycle,
) -> None:
    service, session, *_ = lifecycle
    service.start(session, "hello")
    _hit(lifecycle, "quota")
    _resume(lifecycle)
    assert _hit(lifecycle, "unknown reset") is SessionState.PAUSED_LIMIT
    assert _held_for(lifecycle) == timedelta(hours=1)


def test_hourly_tries_do_not_forget_the_reset_that_was_already_tried(lifecycle: Lifecycle) -> None:
    service, session, *_ = lifecycle
    service.start(session, "hello")
    _hit(lifecycle, "quota")
    _resume(lifecycle)
    _hit(lifecycle, "unknown reset")
    _resume(lifecycle)
    assert _hit(lifecycle, "quota") is SessionState.FAILED


def test_progress_forgets_that_the_reset_was_unknown(lifecycle: Lifecycle) -> None:
    service, session, *_ = lifecycle
    service.start(session, "hello")
    _hit(lifecycle, "unknown reset")
    _resume(lifecycle)
    _hit(lifecycle, "progress", "flaky")
    assert service.get_session(session.id).recovery == Recovery(
        retries=1, problem=ResumeProblem(kind="retrying", error="Overloaded")
    )


def test_a_limit_without_a_reset_uses_the_latest_known_one(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session]
) -> None:
    service, session, *_ = lifecycle
    _use_up(stored_session[0], NOW + timedelta(days=1))
    service.start(session, "hello")
    assert _hit(lifecycle, "unknown reset") is SessionState.PAUSED_LIMIT
    assert _held_for(lifecycle) == timedelta(days=1, minutes=1)


def test_the_same_reset_is_never_resumed_twice(lifecycle: Lifecycle) -> None:
    service, session, *_ = lifecycle
    service.start(session, "hello")
    assert _hit(lifecycle, "quota") is SessionState.PAUSED_LIMIT
    _resume(lifecycle)
    assert _hit(lifecycle, "quota") is SessionState.FAILED


def test_a_reported_reset_is_resumed_one_minute_after_it(lifecycle: Lifecycle) -> None:
    service, session, *_ = lifecycle
    service.start(session, "hello")
    assert _hit(lifecycle, "quota") is SessionState.PAUSED_LIMIT
    assert _held_for(lifecycle) == timedelta(minutes=6)


def test_progress_gives_the_retries_back(lifecycle: Lifecycle) -> None:
    service, session, *_ = lifecycle
    service.start(session, "hello")
    for _ in range(3):
        _hit(lifecycle, "flaky")
        _resume(lifecycle)
    assert _hit(lifecycle, "progress", "flaky") is SessionState.PAUSED_LIMIT


def test_a_limit_after_progress_may_return_at_the_same_reset(lifecycle: Lifecycle) -> None:
    service, session, *_ = lifecycle
    service.start(session, "hello")
    assert _hit(lifecycle, "quota") is SessionState.PAUSED_LIMIT
    _resume(lifecycle)
    assert _hit(lifecycle, "progress", "quota") is SessionState.PAUSED_LIMIT


def test_only_a_reply_gives_the_turn_limit_continue_back(lifecycle: Lifecycle) -> None:
    service, session, *_ = lifecycle
    service.start(session, "hello")
    _hit(lifecycle, "turns")
    _resume(lifecycle)
    assert _hit(lifecycle, "progress", "turns") is SessionState.FAILED


def test_a_reply_gives_the_turn_limit_continue_back(lifecycle: Lifecycle) -> None:
    service, session, *_ = lifecycle
    service.start(session, "hello")
    _hit(lifecycle, "turns")
    _resume(lifecycle)
    assert _hit(lifecycle, "wait") is SessionState.WAITING_INPUT
    service.reply(session.id, open_question(service, session.id), "go on")
    assert _hit(lifecycle, "turns") is SessionState.PAUSED_LIMIT


def test_a_retryable_error_before_a_session_id_fails_the_session(lifecycle: Lifecycle) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    execution.lines = ["flaky\n"]
    failed = service.consume_logs(session.id)
    assert failed.state is SessionState.FAILED
    assert failed.error_message == "The provider reported no session to resume"
