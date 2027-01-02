import pytest

from server_stop_model import Model, Protection, explore


def test_every_order_of_steps_ends_the_server_without_losing_work() -> None:
    explored = explore(Model())

    assert explored.states > 500
    assert explored.broken == set()


@pytest.mark.parametrize(
    ("protection", "problem"),
    [
        (Protection.REFUSE_NEW_STARTS, "a start begins after the stop"),
        (Protection.WAIT_FOR_STARTS, "a start is cut off before the deadline"),
        (Protection.WAIT_FOR_JOBS, "a job is cut off before the deadline"),
        (Protection.WAIT_FOR_LOOK, "a look is cut off although it answers"),
        (Protection.WAIT_FOR_REQUESTS, "an agent goes on after its cancel"),
        (Protection.CANCEL_COUNTS_AT_ONCE, "an agent goes on after its cancel"),
        (Protection.CANCEL_DURING_THE_STOP, "an agent goes on after its cancel"),
        (Protection.STARTS_AFTER_JOBS, "an agent goes on after its cancel"),
        (Protection.DATABASE_BEFORE_EXECUTOR, "a working agent is saved as waiting"),
        (Protection.LOCK_LAST, "two servers write one log"),
        (Protection.DEADLINE, "the stop never ends"),
        (Protection.EXECUTOR_LOCK, "two executors work at once"),
        (Protection.STOP_BEATS_RESTART, "a stop starts Nightdokk again"),
        (Protection.STOP_DURING_THE_START, "a stop is lost"),
    ],
)
def test_the_model_notices_a_missing_protection(protection: Protection, problem: str) -> None:
    assert problem in explore(Model(without=protection)).broken
