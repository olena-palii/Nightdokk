from datetime import timedelta
from uuid import UUID

import pytest

from nightdokk.adapters.sqlite.database import Database
from nightdokk.adapters.sqlite.runs import SqliteRunRepository
from nightdokk.app.limits import LimitScheduler
from nightdokk.core.models import OrchestratorRunState, Session
from nightdokk.core.ports import ContainerSpec
from nightdokk.core.runs import build_runs
from nightdokk.core.start_pace import OverloadedReason
from support import Lifecycle, younger
from test_orchestrator_runner import runner_api
from test_queue_holds import NOW, OTHER, Line, use_up
from test_sign_ins import update_agent_starts

__all__ = ["runner_api"]

State = OrchestratorRunState


class Overloads(Line):
    def __init__(self, lifecycle: Lifecycle, stored: tuple[Database, Session]) -> None:
        super().__init__(lifecycle, stored)
        self.single = stored[1]
        self.queued = [self.start() for _ in range(4)]

    def overload(self, *run_ids: UUID) -> None:
        for run_id in run_ids:
            self.print(run_id, "id", "overloaded")

    def work(self, *run_ids: UUID) -> None:
        self.node.interrupt = True
        for run_id in run_ids:
            with pytest.raises(ConnectionError):
                self.print(run_id, "id", "tool")
            assert self.session(run_id).open_tool_calls
        self.node.interrupt = False

    def finish(self, *run_ids: UUID) -> None:
        for run_id in run_ids:
            self.print(run_id, "done")

    def running(self) -> list[UUID]:
        runs = [*self.working, *self.queued]
        return [run_id for run_id in runs if self.states([run_id]) == [State.RUNNING]]

    def session(self, run_id: UUID) -> Session:
        return self.direct.runs.step_sessions(run_id)[-1]


@pytest.fixture
def line(lifecycle: Lifecycle, stored_session: tuple[Database, Session]) -> Overloads:
    return Overloads(lifecycle, stored_session)


def test_after_an_overload_nothing_starts_for_two_minutes_and_then_fewer_runs_at_once(
    line: Overloads,
) -> None:
    line.overload(*line.working)
    line.after(seconds=1)
    assert line.holds() == [("overloaded", "codex", NOW + timedelta(minutes=2))]

    line.after(seconds=118)
    assert line.running() == []

    line.after(seconds=1)
    assert len(line.running()) == 2
    assert set(line.running()) < set(line.working)


def test_an_agent_that_worked_before_the_overload_counts_as_starting_again(
    line: Overloads,
) -> None:
    line.work(*line.working)
    for run_id in line.working:
        line.print(run_id, "id", "tool", "overloaded")
    line.after(minutes=2)

    assert len(line.running()) == 2


def test_agents_that_work_during_the_update_do_not_count_as_starting(line: Overloads) -> None:
    *at_work, refused = line.working
    line.work(*at_work)
    update_agent_starts(line.database)
    line.overload(refused)
    line.after(minutes=2)

    assert line.running() == line.working


def test_each_later_overload_takes_one_more_place_but_never_the_last(line: Overloads) -> None:
    line.overload(*line.working)
    for _ in range(3):
        line.after(minutes=15)
        tried = line.running()
        line.overload(*tried)
    line.after(minutes=15)

    assert len(line.running()) == 1
    line.after(hours=1)
    assert len(line.running()) == 1


def test_a_run_that_works_makes_room_for_the_next_one(line: Overloads) -> None:
    line.overload(*line.working)
    line.after(minutes=2)
    first, second = line.running()

    line.work(first)
    line.after(seconds=1)

    assert set(line.running()) == set(line.working)
    line.finish(first)
    line.after(seconds=1)
    assert line.states(line.queued) == [State.QUEUED] * 4
    line.finish(second)
    line.after(seconds=1)
    assert line.states(line.queued) == [State.RUNNING] * 2 + [State.QUEUED] * 2


def test_after_two_starts_that_work_all_places_start_at_once_again(line: Overloads) -> None:
    line.overload(*line.working)
    line.after(minutes=2)
    line.work(*line.running())
    line.after(seconds=1)
    line.finish(*line.working)
    line.after(seconds=1)

    assert line.running() == line.queued[:3]


def test_an_old_agent_takes_no_place_after_every_place_is_back(line: Overloads) -> None:
    first, second, old = line.working
    line.work(old)
    line.overload(first, second)
    line.after(minutes=2)
    line.work(first, second)
    line.print(old, "id", "tool", "overloaded")
    line.finish(first, second)
    line.after(minutes=2)

    assert line.running() == [old, *line.queued[:2]]


def test_an_overload_just_before_the_agent_starts_keeps_the_paused_run_waiting(
    line: Overloads, monkeypatch: pytest.MonkeyPatch
) -> None:
    paused, other, at_work = line.working
    line.work(at_work)
    line.overload(paused)
    start = line.node.start_container

    def start_late(spec: ContainerSpec) -> str:
        line.overload(other)
        return start(spec)

    with monkeypatch.context() as meanwhile:
        meanwhile.setattr(line.node, "start_container", start_late)
        line.after(minutes=2)

    session = line.session(paused)
    assert session.state == "paused_limit"
    assert session.recovery.problem is not None
    assert session.recovery.problem.kind == "overloaded"
    assert line.running() == [at_work]
    line.after(minutes=2)
    assert line.running() == line.working


def test_an_overload_while_the_limit_is_known_to_be_used_up_takes_no_place(
    line: Overloads,
) -> None:
    use_up(line, "codex", hours=3)
    line.overload(*line.working)
    line.after(hours=3, minutes=1)

    assert line.running() == line.working


def test_an_old_number_does_not_turn_an_overload_into_a_used_up_limit(line: Overloads) -> None:
    use_up(line, "codex", hours=100)
    line.after(hours=2, seconds=1)
    line.overload(*line.working)
    line.after(minutes=2)

    assert len(line.running()) == 2


def test_an_overloaded_session_tries_after_two_five_and_then_every_fifteen_minutes(
    line: Overloads,
) -> None:
    run_id, *others = line.working
    line.work(*others)
    for minutes in (2, 5, 15, 15):
        before = line.clock.now()
        line.overload(run_id)
        paused = line.session(run_id).paused_limit
        assert paused is not None
        assert paused.resume_at - before == timedelta(minutes=minutes)
        line.after(minutes=minutes)
        assert line.states([run_id]) == [State.RUNNING]


def test_a_run_that_is_refused_every_time_does_not_hold_the_queue(line: Overloads) -> None:
    refused, *others = line.working
    line.finish(*others)
    for minutes in (2, 5):
        line.overload(refused)
        line.after(minutes=minutes)
        line.work(*(run_id for run_id in line.running() if run_id != refused))
    line.overload(refused)
    line.after(minutes=2)

    assert line.states([refused]) == [State.PAUSED_LIMIT]
    assert line.states(line.queued) == [State.RUNNING] * 2 + [State.QUEUED] * 2


def test_a_due_paused_run_starts_before_a_queued_one(line: Overloads) -> None:
    line.overload(*line.working)
    line.clock.offset += timedelta(minutes=2)

    line.runner.tick()
    assert line.running() == []

    line.after(seconds=0)
    assert len(line.running()) == 2
    assert set(line.running()) < set(line.working)


def test_an_overload_is_remembered_after_a_restart(line: Overloads) -> None:
    line.overload(*line.working)
    line.limits = LimitScheduler(line.service, line.clock)

    line.after(seconds=119)
    assert line.running() == []
    line.after(seconds=1)
    assert len(line.running()) == 2
    assert set(line.running()) < set(line.working)


def test_the_queue_names_no_overload_next_to_another_problem(line: Overloads) -> None:
    line.overload(*line.working)
    line.node.disk_full = True
    line.after(seconds=1)
    assert line.holds() == [("disk_full", None, None)]

    line.node.disk_full = False
    line.after(seconds=1)
    assert line.holds() == [("overloaded", "codex", NOW + timedelta(minutes=2))]


def test_an_overload_right_after_a_reset_is_not_shown_as_a_usage_limit(line: Overloads) -> None:
    for run_id in line.working:
        line.print(run_id, "id", "quota")
    line.after(minutes=6)
    line.overload(*line.running())
    line.after(minutes=2)

    assert line.running() != []
    assert line.holds() == [("overloaded", "codex", None)]


def test_another_provider_is_not_held(line: Overloads) -> None:
    line.overload(*line.working)
    other = line.start(OTHER)
    line.after(seconds=1)

    assert line.states([other]) != [State.QUEUED]


def test_a_new_run_waits_at_once(line: Overloads) -> None:
    for run_id in line.queued:
        line.runner.cancel(run_id)
    line.overload(line.working[0])
    line.runner.tick()
    line.runner.cancel(line.working[0])

    assert line.states([line.start()]) == [State.QUEUED]


def test_a_single_session_that_you_start_never_waits(line: Overloads) -> None:
    line.overload(*line.working)

    assert line.service.start(younger(line.single), "Work").state == "running"


def test_the_reason_names_the_overload_and_the_next_try(line: Overloads) -> None:
    line.overload(*line.working)
    line.after(minutes=2)

    [held] = set(line.working) - set(line.running())
    [run] = build_runs(SqliteRunRepository(line.database).get_run_records(held))
    due = NOW + timedelta(minutes=2)
    assert run.reason == OverloadedReason(provider="codex", resume_at=due)


def test_a_used_up_limit_that_becomes_known_moves_the_next_try_to_its_reset(
    line: Overloads,
) -> None:
    line.overload(line.working[0])
    use_up(line, "codex", hours=3)
    line.after(seconds=1)

    session = line.session(line.working[0])
    assert session.paused_limit is not None
    assert session.paused_limit.resume_at == NOW + timedelta(hours=3, minutes=1)
    assert session.recovery.problem is None
    assert session.recovery.overloads == 0
