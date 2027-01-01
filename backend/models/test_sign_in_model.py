import pytest

from sign_in_model import Model, Protection, State, explore

EVERY_PROBLEM = State(singles=2, sign_outs=1, crashes=1)
EARLY = "a queued run started before the wait was over"
WRONG = "what is stored is not what the newest agent showed"

BROKEN_WITHOUT = {
    Protection.STORED: WRONG,
    Protection.SAVED_WITH_THE_LINE: WRONG,
    Protection.NEWEST_START_WINS: WRONG,
    Protection.TRY_WAITS: EARLY,
    Protection.TRY_SAVED_FIRST: EARLY,
    Protection.WAIT_ENDS: "the queue waits for ever",
}


def test_every_order_of_sign_outs_tries_and_restarts_keeps_every_guarantee() -> None:
    explored = explore(Model(), EVERY_PROBLEM)

    assert explored.states > 1000
    assert explored.broken == {}


@pytest.mark.parametrize("protection", list(Protection))
def test_the_model_notices_a_missing_protection(protection: Protection) -> None:
    assert BROKEN_WITHOUT[protection] in explore(Model(without=protection), EVERY_PROBLEM).broken
