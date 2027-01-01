import pytest

from pull_request_model import Model, Protection, State, explore

EVERY_FAILURE = State(failures=2, restarts=1)
TWO = "a run opened two pull requests"
LOST = "a commit of the owner was replaced"
OPEN = "the pull request of a cancelled run stays open"
WAITS = "a run waits for ever for its pull request"
BROKEN_WITHOUT = {
    Protection.LOOKS_FIRST: TWO,
    Protection.SEES_CLOSED: TWO,
    Protection.ONLY_OWN: WAITS,
    Protection.NEVER_FORCES: LOST,
    Protection.CLOSES_AFTER_CANCEL: OPEN,
    Protection.TRIES_AGAIN: WAITS,
}


@pytest.mark.parametrize("start", [State(), EVERY_FAILURE], ids=["none", "every failure"])
def test_every_order_of_publishing_keeps_every_guarantee(start: State) -> None:
    explored = explore(Model(), start)

    assert explored.states > 100
    assert explored.broken == {}


@pytest.mark.parametrize("protection", list(Protection))
def test_the_model_notices_a_missing_protection(protection: Protection) -> None:
    assert BROKEN_WITHOUT[protection] in explore(Model(without=protection), EVERY_FAILURE).broken
