from contextlib import AbstractContextManager
from datetime import timedelta
from sqlite3 import Connection
from uuid import UUID

import pytest

from nightdokk.adapters.sqlite.database import Database
from nightdokk.adapters.sqlite.runs import SqliteRunRepository
from nightdokk.adapters.sqlite.sign_ins import SqliteSignInRepository
from nightdokk.app.limits import LimitScheduler
from nightdokk.core.models import OrchestratorRunState, Session
from nightdokk.core.queue_holds import QueueHold
from nightdokk.core.runs import build_runs
from nightdokk.core.sign_ins import SignedOutReason
from support import Lifecycle, younger
from test_orchestrator_runner import runner_api
from test_queue_holds import OTHER, Line

__all__ = ["runner_api"]

State = OrchestratorRunState


class SignedOut(Line):
    def __init__(self, lifecycle: Lifecycle, stored: tuple[Database, Session]) -> None:
        super().__init__(lifecycle, stored)
        self.single = stored[1]
        self.queued = [self.start() for _ in range(3)]

    def sign_out(self, *run_ids: UUID) -> None:
        for run_id in run_ids:
            self.print(run_id, "id", "signed out")

    def sign_in(self, value: str) -> None:
        folder = self.service.host.storage.sign_in_marks
        folder.mkdir(exist_ok=True)
        (folder / "codex").write_text(value, encoding="utf-8")

    def start_single(self) -> UUID:
        self.single = younger(self.single)
        return self.service.start(self.single, "Work").id

    def single_prints(self, session_id: UUID, *lines: str) -> None:
        self.node.lines = list(lines)
        self.service.consume_logs(session_id)

    def every(self) -> list[State]:
        return self.states([*self.working, *self.queued])

    def working_now(self) -> list[UUID]:
        runs = [*self.working, *self.queued]
        return [run_id for run_id in runs if self.states([run_id]) == [State.RUNNING]]


@pytest.fixture
def line(lifecycle: Lifecycle, stored_session: tuple[Database, Session]) -> SignedOut:
    return SignedOut(lifecycle, stored_session)


WAITING = [State.PAUSED_LIMIT] * 3 + [State.QUEUED] * 3


def test_signed_out_work_waits_for_a_sign_in_however_long_it_takes(line: SignedOut) -> None:
    line.sign_out(*line.working)

    line.after(seconds=1)
    line.after(days=3)

    assert line.every() == WAITING
    [run] = build_runs(SqliteRunRepository(line.database).get_run_records(line.working[0]))
    assert run.reason == SignedOutReason(provider="codex")
    assert line.holds() == [("signed_out", "codex", None)]
    assert "npm run auth:codex" in line.runner.queue_holds[0].message


@pytest.mark.parametrize("way", ["mark", "try again"])
def test_after_a_sign_in_one_paused_run_tries_first_and_then_everything_goes_on(
    line: SignedOut, way: str
) -> None:
    line.sign_out(*line.working)
    line.after(seconds=1)

    if way == "mark":
        line.sign_in("new")
    else:
        assert line.service.sign_ins.try_again("codex").may_try
    line.after(seconds=1)
    line.after(hours=2)

    [tried] = line.working_now()
    assert tried in line.working
    assert "one run tries it" in line.runner.queue_holds[0].message

    line.print(tried, "done")
    line.after(seconds=1)

    others = [run_id for run_id in line.working if run_id != tried]
    assert line.states(others) == [State.RUNNING] * 2
    assert line.holds() == []


def test_a_try_that_is_signed_out_again_makes_everything_wait_for_the_next_sign_in(
    line: SignedOut,
) -> None:
    line.sign_out(*line.working)
    line.sign_in("first")
    line.after(seconds=1)
    line.sign_out(*line.working_now())
    line.after(hours=1)
    assert line.every() == WAITING

    line.sign_in("second")
    line.after(seconds=1)

    assert len(line.working_now()) == 1


@pytest.mark.parametrize("ending", ["broken", "cancel"])
def test_the_next_work_tries_when_a_try_ends_without_showing_anything(
    line: SignedOut, ending: str
) -> None:
    line.sign_out(*line.working)
    line.sign_in("new")
    line.after(seconds=1)
    first = line.working_now()

    if ending == "broken":
        line.print(first[0], "broken")
    else:
        session_id = line.direct.runs.step_sessions(first[0])[-1].id
        line.service.cancel(session_id)
        line.service.executor.carry_out(session_id)
    line.after(seconds=1)

    assert len(line.working_now()) == 1
    assert line.working_now() != first


def test_a_queued_run_tries_when_no_session_waits_and_the_others_wait_for_it(
    line: SignedOut,
) -> None:
    line.print(line.working[0], "signed out")
    line.print(line.working[1], "broken")
    line.print(line.working[2], "broken")
    line.after(seconds=1)
    assert line.states(line.queued) == [State.QUEUED] * 3

    line.sign_in("new")
    line.after(seconds=1)
    line.after(seconds=1)

    assert line.states(line.queued) == [State.RUNNING, State.QUEUED, State.QUEUED]


def test_a_try_that_pauses_goes_on_by_itself_and_the_others_still_wait(line: SignedOut) -> None:
    line.sign_out(*line.working)
    line.sign_in("new")
    line.after(seconds=1)
    tries = line.working_now()
    line.print(tries[0], "id", "flaky")
    line.after(seconds=1)
    assert line.working_now() == []

    line.after(minutes=1)
    line.after(seconds=1)

    assert line.working_now() == tries


def test_a_try_that_works_is_over_even_when_a_newer_agent_was_signed_out(line: SignedOut) -> None:
    line.sign_out(*line.working)
    line.sign_in("new")
    line.after(seconds=1)
    tries = line.working_now()
    line.single_prints(line.start_single(), "signed out")
    line.print(tries[0], "id", "wait")

    line.sign_in("newer")
    line.after(seconds=1)

    assert len([run_id for run_id in line.working_now() if run_id not in tries]) == 1


def test_a_silent_try_blocks_no_later_try_once_another_agent_has_worked(line: SignedOut) -> None:
    line.sign_out(*line.working)
    line.sign_in("new")
    line.after(seconds=1)
    silent = line.working_now()
    line.single_prints(line.start_single(), "done")
    line.after(seconds=1)
    line.sign_out(*(run_id for run_id in line.working_now() if run_id not in silent))
    line.after(seconds=1)
    assert line.working_now() == silent

    line.sign_in("newer")
    line.after(seconds=1)

    assert len(line.working_now()) == 2


def test_a_try_is_remembered_after_a_restart(line: SignedOut) -> None:
    line.sign_out(*line.working)
    line.sign_in("new")
    line.after(seconds=1)
    tries = line.working_now()

    line.limits = LimitScheduler(line.service, line.clock)
    line.after(seconds=1)

    assert line.working_now() == tries


def test_an_agent_that_works_anyway_lets_everything_go_on(line: SignedOut) -> None:
    line.sign_out(*line.working[1:])
    late = line.direct.runs.step_sessions(line.working[0])[-1]
    SqliteSignInRepository(line.database).note_start(late.id, "codex")
    line.after(seconds=1)
    assert line.working_now() == line.working[:1]

    line.print(line.working[0], "done")
    line.after(seconds=1)

    assert line.states(line.working[1:]) == [State.RUNNING] * 2


def test_another_provider_goes_on(line: SignedOut) -> None:
    for run_id in line.queued:
        line.runner.cancel(run_id)
    line.sign_out(*line.working)
    held, other = line.start(), line.start(OTHER)
    line.after(seconds=1)

    assert line.states([held]) == [State.QUEUED]
    assert line.states([other]) != [State.QUEUED]


def test_a_new_run_of_a_signed_out_provider_waits_at_once(line: SignedOut) -> None:
    for run_id in line.queued:
        line.runner.cancel(run_id)
    line.print(line.working[0], "signed out")
    line.after(seconds=1)

    assert line.states([line.start()]) == [State.QUEUED]


def test_a_session_paused_for_another_reason_waits_for_the_sign_in_too(line: SignedOut) -> None:
    line.print(line.working[0], "id", "flaky")
    line.sign_out(line.working[1])
    line.after(minutes=5)

    paused = line.direct.runs.step_sessions(line.working[0])[-1]
    assert paused.state == "paused_limit"
    assert paused.recovery.problem is not None
    assert paused.recovery.problem.kind == "signed_out"


def test_a_lost_first_session_waits_in_the_queue_and_takes_no_place(line: SignedOut) -> None:
    line.sign_out(*line.working)
    line.after(seconds=1)
    others = [line.start(OTHER) for _ in range(3)]
    lost = line.direct.runs.get_run(line.queued[0])
    line.direct.runs.update_run(lost.validated_copy(state=State.RUNNING))

    line.after(seconds=1)

    assert line.direct.runs.step_sessions(lost.id) == []
    assert line.states([lost.id]) == [State.QUEUED]
    assert State.QUEUED not in line.states(others)


def test_a_queued_run_leaves_the_try_to_a_paused_one_that_cannot_continue_yet(
    line: SignedOut,
) -> None:
    line.sign_out(*line.working)
    line.after(seconds=1)
    line.sign_in("new")
    line.service.sign_ins.read_marks()

    line.runner.tick()
    assert line.working_now() == []

    line.after(seconds=1)
    assert len(line.working_now()) == 1
    assert line.working_now()[0] in line.working


def test_a_signed_out_queue_asks_the_computer_once_for_all_its_runs(
    line: SignedOut, monkeypatch: pytest.MonkeyPatch
) -> None:
    line.sign_out(*line.working)
    line.after(seconds=1)
    asked: list[str] = []
    answer = line.node.has_image

    def ask(image: str) -> bool | None:
        asked.append(image)
        return answer(image)

    monkeypatch.setattr(line.node, "has_image", ask)
    line.runner.tick()

    assert len(asked) == 1


def test_the_sign_out_is_shown_next_to_a_problem_of_the_computer(line: SignedOut) -> None:
    line.sign_out(*line.working)
    line.node.disk_full = True
    line.after(seconds=1)
    assert line.holds() == [("disk_full", None, None), ("signed_out", "codex", None)]

    line.node.disk_full = False
    line.after(seconds=1)
    assert line.holds() == [("signed_out", "codex", None)]


def test_the_sign_out_is_shown_while_paused_runs_wait_to_continue_after_a_usage_limit(
    line: SignedOut,
) -> None:
    for run_id in line.working:
        line.print(run_id, "id", "quota")
    line.after(hours=2)
    line.sign_out(*line.working_now())
    line.after(hours=2)

    assert ("signed_out", "codex", None) in line.holds()
    assert line.working_now() == []


def test_a_sign_in_shown_during_a_pass_lets_no_newer_run_go_before_an_older_one(
    line: SignedOut, monkeypatch: pytest.MonkeyPatch
) -> None:
    line.sign_out(*line.working)
    line.sign_in("new")
    line.after(seconds=1)
    [tried] = line.working_now()
    ask = line.service.sign_ins.queue_hold

    def then_the_try_works(provider: str, session_id: UUID | None) -> QueueHold | None:
        answer = ask(provider, session_id)
        line.print(tried, "done")
        return answer

    with monkeypatch.context() as during:
        during.setattr(line.service.sign_ins, "queue_hold", then_the_try_works)
        line.runner.tick()
    assert line.states(line.queued) == [State.QUEUED] * 3

    line.after(seconds=1)
    assert line.states(line.queued)[0] == State.RUNNING


def test_a_session_that_pauses_during_a_pass_still_tries_before_a_queued_run(
    line: SignedOut, monkeypatch: pytest.MonkeyPatch
) -> None:
    for run_id in line.queued:
        line.runner.cancel(run_id)
    line.start(OTHER)
    queued = line.start()
    last, *others = line.working
    for run_id in others:
        line.runner.cancel(run_id)
    asked: list[str] = []
    answer = line.node.has_image

    def sign_out_at_the_second_look(image: str) -> bool | None:
        asked.append(image)
        if len(asked) == 2:
            line.sign_out(last)
            line.service.sign_ins.try_again("codex")
        return answer(image)

    monkeypatch.setattr(line.node, "has_image", sign_out_at_the_second_look)
    line.runner.tick()

    assert len(asked) == 2
    assert line.states([queued]) == [State.QUEUED]
    line.after(seconds=1)
    assert line.states([last, queued]) == [State.RUNNING, State.QUEUED]


def test_a_session_that_pauses_right_before_the_lock_still_tries_before_a_queued_run(
    line: SignedOut, monkeypatch: pytest.MonkeyPatch
) -> None:
    last, *others = line.working
    line.sign_out(*others)
    for run_id in others:
        line.runner.cancel(run_id)
    line.service.sign_ins.try_again("codex")
    hold, write = line.service.sign_ins.queue_hold, line.database.write
    waiting = [last]

    def write_after_the_pause() -> AbstractContextManager[Connection]:
        monkeypatch.setattr(line.database, "write", write)
        line.clock.offset += timedelta(seconds=1)
        line.sign_out(waiting.pop())
        return write()

    def ask(provider: str, session_id: UUID | None) -> QueueHold | None:
        if waiting:
            monkeypatch.setattr(line.database, "write", write_after_the_pause)
        return hold(provider, session_id)

    monkeypatch.setattr(line.service.sign_ins, "queue_hold", ask)
    line.runner.tick()

    assert waiting == []
    assert line.states(line.queued) == [State.QUEUED] * 3
    line.after(seconds=1)
    assert line.working_now() == [last]


def test_the_queue_says_that_a_try_comes_first_and_not_that_it_runs(line: SignedOut) -> None:
    line.sign_out(*line.working)
    line.node.image_missing = True
    line.sign_in("new")
    line.service.sign_ins.read_marks()
    line.runner.tick()

    [message] = [hold.message for hold in line.runner.queue_holds if hold.kind == "signed_out"]
    assert message == "After a sign-in to codex, one run tries it before the others start"
