from datetime import timedelta
from uuid import UUID, uuid4

import pytest

from nightdokk.app.limits import LimitScheduler
from nightdokk.app.stopping import StoppingError
from nightdokk.core.models import Session
from nightdokk.core.ports import ContainerSpec
from nightdokk.core.state_machine import SessionState
from support import Lifecycle

RESET = timedelta(minutes=6)


def _pause(lifecycle: Lifecycle, session: Session) -> None:
    service, _, execution, _, _ = lifecycle
    service.start(session, "hello")
    execution.lines = ["id\n", "quota\n"]
    assert service.consume_logs(session.id).state is SessionState.PAUSED_LIMIT


def _younger(session: Session) -> Session:
    identifier = uuid4()
    created = session.created_at + timedelta(seconds=1)
    return session.validated_copy(
        id=identifier,
        branch_name=f"nightdokk/{identifier}",
        created_at=created,
        updated_at=created,
    )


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
    healthy = _younger(broken)
    _pause(lifecycle, broken)
    _pause(lifecycle, healthy)
    refused = _break_launches(lifecycle, monkeypatch, {broken.id})
    attached: list[UUID] = []
    scheduler = LimitScheduler(service, clock, attached.append)
    clock.offset = RESET

    scheduler.tick()
    scheduler.tick()

    assert service.get_session(broken.id).state is SessionState.PAUSED_LIMIT
    assert service.get_session(healthy.id).state is SessionState.RUNNING
    assert attached == [healthy.id]
    assert refused == [broken.id]


def test_a_resume_that_keeps_failing_waits_longer_and_then_fails_the_session(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, _, clock, _ = lifecycle
    _pause(lifecycle, session)
    _break_launches(lifecycle, monkeypatch, {session.id})
    scheduler = LimitScheduler(service, clock, lambda _: None)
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
    scheduler = LimitScheduler(service, clock, lambda _: None)
    _wait_for_resume(lifecycle)
    scheduler.tick()
    assert service.get_session(session.id).recovery.failed_resumes == 1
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

    def cancel(spec: ContainerSpec) -> str:
        service.cancel(spec.session_id)
        raise RuntimeError("no such image")

    monkeypatch.setattr(execution, "start_container", cancel)
    clock.offset = RESET

    LimitScheduler(service, clock, lambda _: None).tick()

    assert service.get_session(session.id).state is SessionState.CANCELLED


def test_a_stop_of_nightdokk_is_not_counted_as_a_failed_resume(lifecycle: Lifecycle) -> None:
    service, session, _, clock, _ = lifecycle
    _pause(lifecycle, session)
    paused = service.get_session(session.id)
    clock.offset = RESET
    service.starts.stop(60)

    with pytest.raises(StoppingError):
        LimitScheduler(service, clock, lambda _: None).tick()

    assert service.get_session(session.id) == paused


def test_a_stalled_session_that_cannot_be_stopped_does_not_hold_back_the_next(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, stuck, execution, clock, _ = lifecycle
    healthy = _younger(stuck)
    service.start(stuck, "hello")
    service.start(healthy, "hello")
    container = service.get_session(stuck.id).container_id
    stop = execution.stop_container

    def refuse(container_id: str) -> None:
        if container_id == container:
            raise RuntimeError("podman stop failed")
        stop(container_id)

    monkeypatch.setattr(execution, "stop_container", refuse)
    scheduler = LimitScheduler(service, clock, lambda _: None)
    for minute in range(21):
        clock.offset = timedelta(minutes=minute)
        scheduler.tick()

    assert service.get_session(stuck.id).state is SessionState.RUNNING
    assert service.get_session(healthy.id).state is SessionState.FAILED
