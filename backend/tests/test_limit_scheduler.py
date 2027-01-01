from dataclasses import replace
from datetime import timedelta
from uuid import UUID

import pytest

from nightdokk.app.limits import LimitScheduler
from nightdokk.app.stopping import StoppingError
from nightdokk.core.models import ResumeProblem, Session
from nightdokk.core.ports import ContainerInfo, ContainerSpec
from nightdokk.core.state_machine import SessionState
from support import CancelDuringLaunch, Lifecycle, log_readers, run_jobs, younger

RESET = timedelta(minutes=6)


def _pause(lifecycle: Lifecycle, session: Session) -> None:
    service, _, execution, _, _ = lifecycle
    service.start(session, "hello")
    execution.lines = ["id\n", "quota\n"]
    assert service.consume_logs(session.id).state is SessionState.PAUSED_LIMIT


def _break_launches(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch, broken: set[UUID]
) -> list[UUID]:
    execution = lifecycle[2]
    launch = execution.start_container
    refused: list[UUID] = []

    def start(spec: ContainerSpec) -> str:
        if spec.session_id in broken:
            refused.append(spec.session_id)
            raise RuntimeError("no such image")
        return launch(spec)

    monkeypatch.setattr(execution, "start_container", start)
    return refused


def _wait_for_resume(lifecycle: Lifecycle) -> timedelta:
    service, session, _, clock, _ = lifecycle
    paused = service.get_session(session.id).paused_limit
    assert paused is not None
    delay = paused.resume_at - clock.now()
    clock.offset += delay
    return delay


def test_a_failed_resume_does_not_hold_back_other_sessions(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, broken, _, clock, _ = lifecycle
    healthy = younger(broken)
    _pause(lifecycle, broken)
    _pause(lifecycle, healthy)
    refused = _break_launches(lifecycle, monkeypatch, {broken.id})
    readers = log_readers(service)
    readers.clear()
    scheduler = LimitScheduler(service, clock)
    clock.offset = RESET

    scheduler.tick()
    scheduler.tick()

    assert service.get_session(broken.id).state is SessionState.PAUSED_LIMIT
    assert service.get_session(healthy.id).state is SessionState.RUNNING
    assert len(readers) == 1
    assert refused == [broken.id]


def test_a_resume_that_keeps_failing_waits_longer_and_then_fails_the_session(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, _, clock, _ = lifecycle
    _pause(lifecycle, session)
    _break_launches(lifecycle, monkeypatch, {session.id})
    scheduler = LimitScheduler(service, clock)
    _wait_for_resume(lifecycle)

    delays: list[timedelta] = []
    for _ in range(6):
        scheduler.tick()
        delays.append(_wait_for_resume(lifecycle))
    scheduler.tick()

    assert delays == [timedelta(minutes=minutes) for minutes in (1, 2, 4, 8, 16, 32)]
    failed = service.get_session(session.id)
    assert failed.state is SessionState.FAILED
    assert failed.error_message == "The session could not resume 7 times: no such image"


def test_a_successful_resume_starts_the_count_again(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, _, clock, _ = lifecycle
    _pause(lifecycle, session)
    broken = {session.id}
    _break_launches(lifecycle, monkeypatch, broken)
    scheduler = LimitScheduler(service, clock)
    _wait_for_resume(lifecycle)
    scheduler.tick()
    failing = service.get_session(session.id).recovery
    assert failing.failed_resumes == 1
    assert failing.problem == ResumeProblem(kind="retrying", error="no such image")
    _wait_for_resume(lifecycle)
    broken.clear()

    scheduler.tick()

    resumed = service.get_session(session.id)
    assert resumed.state is SessionState.RUNNING
    assert resumed.recovery.failed_resumes == 0


def test_a_session_cancelled_during_a_failing_resume_stays_cancelled(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, execution, clock, _ = lifecycle
    _pause(lifecycle, session)

    def fail(spec: ContainerSpec) -> str:
        assert spec.may_start()
        raise RuntimeError("no such image")

    monkeypatch.setattr(execution, "start_container", fail)
    cancel = CancelDuringLaunch(service, execution, monkeypatch)
    clock.offset = RESET

    LimitScheduler(service, clock).tick()
    cancel.thread.join(5)

    assert service.get_session(session.id).state is SessionState.CANCELLED


def test_a_stop_of_nightdokk_is_not_counted_as_a_failed_resume(lifecycle: Lifecycle) -> None:
    service, session, _, clock, _ = lifecycle
    _pause(lifecycle, session)
    paused = service.get_session(session.id)
    clock.offset = RESET
    service.starts.stop(60)

    with pytest.raises(StoppingError):
        LimitScheduler(service, clock).tick()

    assert service.get_session(session.id) == paused


def test_a_stalled_session_that_cannot_be_stopped_does_not_hold_back_the_next(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, stuck, execution, clock, _ = lifecycle
    healthy = younger(stuck)
    service.start(stuck, "hello")
    service.start(healthy, "hello")
    container = service.get_session(stuck.id).container_id
    stop = execution.stop_container

    def refuse(container_id: str) -> None:
        if container_id == container:
            raise RuntimeError("podman stop failed")
        stop(container_id)

    monkeypatch.setattr(execution, "stop_container", refuse)
    scheduler = LimitScheduler(service, clock)
    for minute in range(21):
        clock.offset = timedelta(minutes=minute)
        scheduler.tick()

    assert service.get_session(stuck.id).state is SessionState.RUNNING
    assert service.get_session(healthy.id).state is SessionState.FAILED


def test_a_paused_session_waits_for_podman_and_continues_when_it_answers(
    lifecycle: Lifecycle,
) -> None:
    service, session, execution, clock, _ = lifecycle
    _pause(lifecycle, session)
    readers = log_readers(service)
    readers.clear()
    scheduler = LimitScheduler(service, clock)
    clock.offset = RESET
    execution.available = False
    for _ in range(240):
        scheduler.tick()
        clock.offset += timedelta(seconds=30)
    waiting = service.get_session(session.id)
    assert waiting.state is SessionState.PAUSED_LIMIT
    assert waiting.recovery.failed_resumes == 0
    assert waiting.recovery.problem is not None
    assert waiting.recovery.problem.kind == "node_unavailable"

    execution.available = True
    scheduler.tick()

    resumed = service.get_session(session.id)
    assert resumed.state is SessionState.RUNNING
    assert resumed.recovery.problem is None
    assert len(readers) == 1


def test_a_running_session_continues_after_podman_was_down(lifecycle: Lifecycle) -> None:
    service, session, execution, clock, _ = lifecycle
    service.start(session, "hello")
    execution.lines = ["id\n"]
    execution.interrupt = True
    with pytest.raises(ConnectionError):
        service.consume_logs(session.id)
    execution.available = False
    service.hold_for_problem(service.get_session(session.id), RuntimeError("log cut off"))
    assert service.get_session(session.id).state is SessionState.RUNNING

    execution.available = True
    log_readers(service).clear()
    service.waiting_actions.carry_out_waiting()
    run_jobs(service)
    assert service.get_session(session.id).state is SessionState.PAUSED_LIMIT
    clock.offset = timedelta(seconds=30)
    LimitScheduler(service, clock).tick()

    assert service.get_session(session.id).state is SessionState.RUNNING
    assert execution.stopped == ["1"]
    assert len(execution.launched) == 2


def test_a_reader_error_while_podman_answers_leaves_the_session_running(
    lifecycle: Lifecycle,
) -> None:
    service, session, *_ = lifecycle
    service.start(session, "hello")
    service.hold_for_problem(service.get_session(session.id), RuntimeError("bad line"))
    assert service.get_session(session.id).state is SessionState.RUNNING


def test_a_session_podman_stopped_before_it_could_be_resumed_fails(lifecycle: Lifecycle) -> None:
    service, session, execution, *_ = lifecycle
    service.start(session, "hello")
    execution.available = False
    service.hold_for_problem(service.get_session(session.id), RuntimeError("connection lost"))
    execution.available = True
    log_readers(service).clear()
    service.waiting_actions.carry_out_waiting()
    run_jobs(service)
    failed = service.get_session(session.id)
    assert failed.state is SessionState.FAILED
    assert failed.error_message is not None and "Podman stopped" in failed.error_message


def test_a_container_whose_start_cannot_be_stored_is_stopped_and_counted(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, execution, clock, _ = lifecycle
    _pause(lifecycle, session)

    def refuse(*_: object, **__: object) -> Session:
        raise RuntimeError("database is locked")

    monkeypatch.setattr(service.executor.states, "move", refuse)
    scheduler = LimitScheduler(service, clock)
    for _ in range(3):
        _wait_for_resume(lifecycle)
        scheduler.tick()

    assert service.get_session(session.id).recovery.failed_resumes == 3
    assert [str(number) for number in range(2, 5)] == [
        container for container in execution.stopped if container != "1"
    ]


def test_an_error_after_the_last_attempt_does_not_hold_back_other_sessions(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, broken, _, clock, _ = lifecycle
    healthy = younger(broken)
    _pause(lifecycle, broken)
    _break_launches(lifecycle, monkeypatch, {broken.id})
    scheduler = LimitScheduler(service, clock)
    _wait_for_resume(lifecycle)
    for _ in range(6):
        scheduler.tick()
        _wait_for_resume(lifecycle)
    _pause(lifecycle, healthy)
    clock.offset += RESET
    hold = service.hold_for_problem

    def hold_and_fail(expected: Session, error: Exception) -> None:
        hold(expected, error)
        raise OSError("disk is full")

    monkeypatch.setattr(service, "hold_for_problem", hold_and_fail)

    scheduler.tick()

    assert service.get_session(broken.id).state is SessionState.FAILED
    assert service.get_session(healthy.id).state is SessionState.RUNNING


def test_silence_while_podman_does_not_answer_is_not_a_stall(lifecycle: Lifecycle) -> None:
    service, session, execution, clock, _ = lifecycle
    service.start(session, "hello")
    scheduler = LimitScheduler(service, clock)

    def pass_minutes(count: int) -> SessionState:
        for _ in range(count):
            clock.offset += timedelta(minutes=1)
            scheduler.tick()
        return service.get_session(session.id).state

    execution.available = False
    assert pass_minutes(30) is SessionState.RUNNING
    execution.available = True
    assert pass_minutes(5) is SessionState.RUNNING
    assert pass_minutes(20) is SessionState.FAILED


def _end_with(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch, code: int, last: str = "progress"
) -> Session:
    service, session, execution, _, _ = lifecycle
    execution.lines = ["id\n", f"{last}\n"]
    inspect = execution.inspect_container

    def stopped(container_id: str) -> ContainerInfo:
        return replace(inspect(container_id), exit_code=code)

    with monkeypatch.context() as patch:
        patch.setattr(execution, "inspect_container", stopped)
        return service.consume_logs(session.id)


@pytest.mark.parametrize("code", [130, 137, 143])
def test_a_container_stopped_just_before_podman_waits_for_podman(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch, code: int
) -> None:
    service, session, execution, clock, _ = lifecycle
    service.start(session, "hello")
    ended = _end_with(lifecycle, monkeypatch, code)
    assert ended.state is SessionState.PAUSED_LIMIT
    execution.available = False
    scheduler = LimitScheduler(service, clock)
    clock.offset = timedelta(seconds=10)
    scheduler.tick()
    problem = service.get_session(session.id).recovery.problem
    assert problem is not None and problem.kind == "node_unavailable"

    execution.available = True
    clock.offset += timedelta(seconds=30)
    scheduler.tick()

    assert service.get_session(session.id).state is SessionState.RUNNING


def test_work_that_ends_without_the_end_of_the_answer_is_not_done(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, _, _, _ = lifecycle
    service.start(session, "hello")
    ended = _end_with(lifecycle, monkeypatch, 0)
    assert ended.state is SessionState.FAILED
    assert ended.error_message == "The agent stopped before it finished its answer"


@pytest.mark.parametrize("code", [0, 137, 143])
def test_an_answer_that_had_ended_is_done_however_the_container_ends(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch, code: int
) -> None:
    service, session, _, _, _ = lifecycle
    service.start(session, "hello")
    assert _end_with(lifecycle, monkeypatch, code, "done").state is SessionState.COMPLETED


def test_a_container_that_keeps_being_stopped_fails_the_session(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, _, clock, _ = lifecycle
    service.start(session, "hello")
    scheduler = LimitScheduler(service, clock)
    for _ in range(3):
        assert _end_with(lifecycle, monkeypatch, 137).state is SessionState.PAUSED_LIMIT
        _wait_for_resume(lifecycle)
        scheduler.tick()

    failed = _end_with(lifecycle, monkeypatch, 137)

    assert failed.state is SessionState.FAILED
    assert failed.error_message == "Container exit code: 137"


def test_a_stop_explained_by_podman_going_away_is_not_counted(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    scheduler = LimitScheduler(service, lifecycle[3])
    for _ in range(4):
        assert _end_with(lifecycle, monkeypatch, 143).state is SessionState.PAUSED_LIMIT
        _wait_for_resume(lifecycle)
        execution.available = False
        scheduler.tick()
        _wait_for_resume(lifecycle)
        execution.available = True
        scheduler.tick()

    assert service.get_session(session.id).state is SessionState.RUNNING


def test_an_agent_that_exits_with_its_own_error_fails_at_once(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, *_ = lifecycle
    service.start(session, "hello")
    assert _end_with(lifecycle, monkeypatch, 1).state is SessionState.FAILED


def test_podman_answering_again_right_after_the_check_costs_no_attempt(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, execution, clock, _ = lifecycle
    _pause(lifecycle, session)
    broken = {session.id}
    _break_launches(lifecycle, monkeypatch, broken)
    scheduler = LimitScheduler(service, clock)
    _wait_for_resume(lifecycle)
    for _ in range(6):
        scheduler.tick()
        _wait_for_resume(lifecycle)
    answers = iter([False])
    monkeypatch.setattr(execution, "is_available", lambda: next(answers, True))

    scheduler.tick()

    waiting = service.get_session(session.id)
    assert waiting.state is SessionState.PAUSED_LIMIT
    assert waiting.recovery.failed_resumes == 6
    broken.clear()
    _wait_for_resume(lifecycle)
    scheduler.tick()
    assert service.get_session(session.id).state is SessionState.RUNNING
