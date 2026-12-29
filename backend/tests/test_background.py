from collections.abc import Callable
from datetime import timedelta

import pytest

from nightdokk.app.background import BackgroundLoop, Jobs
from nightdokk.app.limits import LimitScheduler
from nightdokk.app.node_watch import NodeWatch
from nightdokk.core.state_machine import SessionState
from support import Lifecycle

EVERY_JOB = {"quotas", "database", "branches", "workflows", "checks", "containers", "unneeded"}


def _loop(lifecycle: Lifecycle, ran: list[str], broken: frozenset[str]) -> BackgroundLoop:
    service, _, execution, clock, _ = lifecycle

    def job(name: str) -> Callable[[], None]:
        def run() -> None:
            ran.append(name)
            if name in broken:
                raise RuntimeError(f"{name} failed")

        return run

    return BackgroundLoop(
        clock,
        Jobs(
            recover=lambda: None,
            scheduler=LimitScheduler(service, clock),
            node=NodeWatch(execution),
            refresh_quotas=job("quotas"),
            keep_database=job("database"),
            fetch_branches=job("branches"),
            advance_workflows=job("workflows"),
            run_checks=job("checks"),
            remove_containers=job("containers"),
            stop_containers=job("unneeded"),
        ),
    )


def _pass(lifecycle: Lifecycle, loop: BackgroundLoop, duration: timedelta) -> None:
    clock = lifecycle[3]
    end = clock.offset + duration
    while clock.offset < end:
        clock.offset += timedelta(seconds=30)
        loop.run_due()


@pytest.mark.parametrize("outage", [2, 18, 45])
def test_an_outage_of_any_length_does_not_count_as_silence(
    lifecycle: Lifecycle, outage: int
) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    loop = _loop(lifecycle, [], frozenset())
    _pass(lifecycle, loop, timedelta(minutes=1))
    execution.available = False
    _pass(lifecycle, loop, timedelta(minutes=outage))
    execution.available = True

    _pass(lifecycle, loop, timedelta(minutes=19))
    assert service.get_session(session.id).state is SessionState.RUNNING

    _pass(lifecycle, loop, timedelta(minutes=2))
    assert service.get_session(session.id).state is SessionState.FAILED


def test_the_database_is_kept_every_day_while_podman_is_down(lifecycle: Lifecycle) -> None:
    ran: list[str] = []
    loop = _loop(lifecycle, ran, frozenset())
    lifecycle[2].available = False
    for _ in range(3):
        loop.run_due()
        lifecycle[3].offset += timedelta(days=1)

    assert ran.count("database") == 3
    assert set(ran) == {"database", "quotas"}

    lifecycle[2].available = True
    loop.run_due()
    assert set(ran) == EVERY_JOB


def test_a_failing_job_does_not_hold_back_the_others(lifecycle: Lifecycle) -> None:
    ran: list[str] = []
    loop = _loop(lifecycle, ran, frozenset(EVERY_JOB))

    _pass(lifecycle, loop, timedelta(minutes=6))

    assert set(ran) == EVERY_JOB
    assert ran.count("database") == 2
