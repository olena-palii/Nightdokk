from collections.abc import Callable
from datetime import timedelta

import pytest

from demo.fakes import NOW
from nightdokk.adapters.sqlite.database import Database
from nightdokk.adapters.sqlite.usage import SqliteLimitRepository
from nightdokk.app.limits import LimitScheduler
from nightdokk.app.session_executor import NO_CONNECTION
from nightdokk.core.models import LimitWindow, Session
from nightdokk.core.state_machine import SessionState
from support import Lifecycle

WEEK_ENDS = timedelta(days=2)
HOUR = timedelta(hours=1)
MARGIN = timedelta(minutes=1)


class Waiting:
    def __init__(self, lifecycle: Lifecycle, database: Database) -> None:
        self.service, self.session, self.node, self.clock, _ = lifecycle
        self.limits = SqliteLimitRepository(database)
        self.scheduler = LimitScheduler(self.service, self.clock)
        self.service.start(self.session, "hello")
        self.hit("unknown reset")

    def hit(self, line: str) -> None:
        self.node.lines = ["id\n", f"{line}\n"]
        self.service.consume_logs(self.session.id)

    @property
    def now(self) -> Session:
        return self.service.get_session(self.session.id)

    def resumes_after(self) -> timedelta:
        assert self.now.paused_limit is not None
        return self.now.paused_limit.resume_at - NOW

    def learn(self, resets_after: timedelta, left: float = 0.0) -> None:
        self.limits.upsert_limit(
            LimitWindow(
                provider=self.session.provider,
                account_id="default",
                window_kind="7d",
                remaining_pct=left,
                resets_at=NOW + resets_after,
                source="provider_telemetry",
                updated_at=self.clock.now(),
            )
        )

    def tick_after(self, passed: timedelta) -> SessionState:
        self.clock.offset = passed
        self.scheduler.tick()
        return self.now.state


@pytest.fixture
def waiting(lifecycle: Lifecycle, stored_session: tuple[Database, Session]) -> Waiting:
    return Waiting(lifecycle, stored_session[0])


@pytest.mark.parametrize("resets_after", [WEEK_ENDS, timedelta(minutes=20)])
def test_an_hourly_wait_moves_to_the_reset_that_became_known(
    waiting: Waiting, resets_after: timedelta
) -> None:
    waiting.learn(resets_after)
    assert waiting.tick_after(timedelta(seconds=10)) is SessionState.PAUSED_LIMIT
    assert waiting.resumes_after() == resets_after + MARGIN
    recovery = waiting.now.recovery
    assert (recovery.limit_reset, recovery.next_limit_try) == (NOW + resets_after, None)

    before = resets_after + MARGIN - timedelta(seconds=1)
    assert waiting.tick_after(before) is SessionState.PAUSED_LIMIT
    assert waiting.tick_after(resets_after + MARGIN) is SessionState.RUNNING


def test_a_reset_that_becomes_known_when_the_hour_is_over_still_counts(waiting: Waiting) -> None:
    waiting.learn(WEEK_ENDS)
    assert waiting.tick_after(HOUR) is SessionState.PAUSED_LIMIT
    assert waiting.resumes_after() == WEEK_ENDS + MARGIN


def test_a_window_with_something_left_keeps_the_hourly_try(waiting: Waiting) -> None:
    waiting.learn(WEEK_ENDS, left=1.0)
    assert waiting.tick_after(HOUR - timedelta(seconds=1)) is SessionState.PAUSED_LIMIT
    assert waiting.resumes_after() == HOUR
    assert waiting.tick_after(HOUR) is SessionState.RUNNING


def test_a_learned_reset_replaces_an_earlier_note_of_a_lost_connection(waiting: Waiting) -> None:
    waiting.service.note_problem(waiting.now, NO_CONNECTION)
    problem = waiting.now.recovery.problem
    assert problem is not None and problem.kind == "no_connection"
    waiting.learn(WEEK_ENDS)
    waiting.tick_after(HOUR)
    assert waiting.resumes_after() == WEEK_ENDS + MARGIN
    assert waiting.now.recovery.problem is None


def test_a_wait_for_something_else_is_left_alone(waiting: Waiting) -> None:
    waiting.clock.offset = HOUR
    waiting.scheduler.tick()
    waiting.hit("flaky")
    due = waiting.resumes_after()
    waiting.learn(WEEK_ENDS)
    waiting.tick_after(HOUR + timedelta(seconds=1))
    assert waiting.resumes_after() == due


@pytest.mark.parametrize("act", ["cancel", "archive"])
def test_a_session_that_ended_meanwhile_is_not_paused_again(
    waiting: Waiting, monkeypatch: pytest.MonkeyPatch, act: str
) -> None:
    stale = waiting.now
    action: Callable[[object], object] = getattr(waiting.service, act)
    action(waiting.session.id)
    ended = waiting.now
    waiting.learn(WEEK_ENDS)
    monkeypatch.setattr(waiting.service, "list_resumable_sessions", lambda: [stale])
    waiting.tick_after(timedelta(seconds=10))
    assert waiting.now == ended


def test_an_agent_that_already_continued_is_not_paused_again(
    waiting: Waiting, monkeypatch: pytest.MonkeyPatch
) -> None:
    stale = waiting.now
    assert waiting.tick_after(HOUR) is SessionState.RUNNING
    running = waiting.now
    waiting.learn(WEEK_ENDS)
    monkeypatch.setattr(waiting.service, "list_resumable_sessions", lambda: [stale])
    waiting.scheduler.tick()
    assert waiting.now == running
