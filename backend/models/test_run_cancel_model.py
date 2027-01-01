import pytest

from run_cancel_model import Model, Protection, State, explore

EVERY_FAILURE = State(stop_failures=2, save_failures=1, restarts=1)
BROKEN_WITHOUT = {
    Protection.TAKES_TURNS: "a cancelled run did not stay cancelled",
    Protection.ENDS_TOGETHER: "the session of a run that is over stays open",
    Protection.STOPS_CHECKS: "the checks of a run that is over hold up all others",
    Protection.STOPS_AGAIN: "the checks of a run that is over hold up all others",
    Protection.SHOWS_THE_STOP: "a cancelled run looked finished while its agent could run",
}


@pytest.mark.parametrize("start", [State(), EVERY_FAILURE], ids=["none", "every failure"])
def test_every_order_of_a_cancel_keeps_every_guarantee(start: State) -> None:
    explored = explore(Model(), start)

    assert explored.states > 30
    assert explored.broken == set()


@pytest.mark.parametrize("protection", list(Protection))
def test_the_model_notices_a_missing_protection(protection: Protection) -> None:
    assert BROKEN_WITHOUT[protection] in explore(Model(without=protection), EVERY_FAILURE).broken
