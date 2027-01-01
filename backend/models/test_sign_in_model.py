import pytest

from sign_in_model import Model, Protection, State, explore

EVERY_PROBLEM = State(queue=1, singles=1, sign_outs=1, crashes=1, lost_marks=1, pauses=1)
WRONG = "what is stored is not what the newest agent showed"
TWO_TRIES = "two tries ran at once"
FOR_EVER = "the work waits for ever"
FOR_YOU = "after a sign-in the work waits for you"

BROKEN_WITHOUT = {
    Protection.STORED: WRONG,
    Protection.SAVED_WITH_THE_LINE: WRONG,
    Protection.NEWEST_START_WINS: WRONG,
    Protection.NO_TRY_WITHOUT_A_SIGN_IN: "held work started without a sign-in",
    Protection.ONE_TRY: TWO_TRIES,
    Protection.TRY_SAVED_FIRST: TWO_TRIES,
    Protection.TRY_ENDS: FOR_EVER,
    Protection.MARK_STAYS: FOR_YOU,
    Protection.SIGN_IN_HAS_A_PLACE: FOR_YOU,
    Protection.WAITING_MAY_TRY: FOR_EVER,
}


def test_every_order_of_sign_outs_sign_ins_tries_and_restarts_keeps_every_guarantee() -> None:
    explored = explore(Model(), EVERY_PROBLEM)

    assert explored.states > 10_000
    assert explored.broken == {}


@pytest.mark.parametrize("protection", list(Protection))
def test_the_model_notices_a_missing_protection(protection: Protection) -> None:
    assert BROKEN_WITHOUT[protection] in explore(Model(without=protection), EVERY_PROBLEM).broken
