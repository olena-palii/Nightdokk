import pytest

from container_model import DONE, Model, Protection, State, explore

TWO_CANCELS = State(stop=DONE, stop_failures=1, proxy_failures=1, report_failures=1)
FAILURES = State(second=DONE, outages=1, stop_failures=2, save_failures=1)
RESTART = State(second=DONE, stop=DONE, stop_failures=1, report_failures=1, restarts=1)
NO_READER = State(second=DONE, stop=DONE, thread_failures=1, checks=1)
UNSAVED_START = State(second=DONE, stop=DONE, stop_failures=2, save_failures=3, restarts=1)
CUT_OFF_RECOVERY = State(second=DONE, stop=DONE, stop_failures=1, save_failures=1, restarts=2)
UNSTARTED = State(
    second=DONE, stop=DONE, stop_failures=1, save_failures=1, slow_starts=1, restarts=1
)
NO_FAILURE = State(first=DONE, second=DONE, stop=DONE)

EVERY_FAILURE = State(
    second=DONE,
    outages=1,
    stop_failures=2,
    proxy_failures=2,
    save_failures=1,
    report_failures=1,
    thread_failures=1,
    checks=1,
)


@pytest.mark.parametrize(
    "start",
    [TWO_CANCELS, FAILURES, RESTART, NO_READER, UNSAVED_START, UNSTARTED, CUT_OFF_RECOVERY],
    ids=[
        "cancels",
        "failures",
        "restart",
        "no reader",
        "unsaved start",
        "unstarted",
        "cut off recovery",
    ],
)
def test_every_order_of_steps_keeps_every_guarantee(start: State) -> None:
    explored = explore(Model(), start)

    assert explored.states > 10_000
    assert explored.broken == {}


@pytest.mark.parametrize("protection", list(Protection))
def test_the_model_notices_a_missing_protection(protection: Protection) -> None:
    model = Model(without=protection)
    starts = (NO_FAILURE, CUT_OFF_RECOVERY, UNSTARTED, NO_READER, EVERY_FAILURE)
    assert any(explore(model, start).broken for start in starts)
