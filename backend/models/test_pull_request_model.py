import pytest

from pull_request_model import Model, Protection, State, explore

EVERY_FAILURE = State(failures=2, restarts=1)
TWO = "a run opened two pull requests"
LOST = "a commit of the owner was replaced"
OPEN = "the pull request of a cancelled run stays open"
WAITS = "a run waits for ever for its pull request"
UNCHECKED = "you are shown a commit whose checks never passed"
UNNOTICED = "a run does not notice how its pull request ended"
CANCELLED = "a run is cancelled although nobody closed its pull request"
NOTHING = "a press of Check again does nothing"
BROKEN_WITHOUT = {
    Protection.LOOKS_FIRST: TWO,
    Protection.SEES_CLOSED: TWO,
    Protection.ONLY_OWN: WAITS,
    Protection.NEVER_FORCES: LOST,
    Protection.CLOSES_AFTER_CANCEL: OPEN,
    Protection.TRIES_AGAIN: WAITS,
    Protection.KNOWS_THE_COMMIT: UNCHECKED,
    Protection.KEEPS_A_PRESS: NOTHING,
    Protection.KEEPS_READING: UNNOTICED,
    Protection.MARKS_ITS_CLOSE: CANCELLED,
}


@pytest.mark.parametrize("start", [State(), EVERY_FAILURE], ids=["none", "every failure"])
def test_every_order_of_publishing_keeps_every_guarantee(start: State) -> None:
    explored = explore(Model(), start)

    assert explored.states > 100
    assert explored.broken == {}


@pytest.mark.parametrize("protection", list(Protection))
def test_the_model_notices_a_missing_protection(protection: Protection) -> None:
    assert BROKEN_WITHOUT[protection] in explore(Model(without=protection), EVERY_FAILURE).broken
