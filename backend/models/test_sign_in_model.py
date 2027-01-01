import pytest

from sign_in_model import Agent, Known, Model, Protection, State, explore

EVERY_PROBLEM = State(queue=1, singles=1, sign_outs=1, crashes=1, lost_marks=1, pauses=1)
EARLIER_SIGN_IN = EVERY_PROBLEM._replace(
    waiting=0, starts=1, mark=True, is_told=True, truth=Known(sign_in=1)
)
SIGNED_OUT_SINCE = EARLIER_SIGN_IN._replace(signed_in=False, is_told=False)
WRONG = "what is stored is not what the newest agent showed"
TWO_TRIES = "two tries ran at once"
NO_SIGN_IN = "held work started without a sign-in"
QUEUE_FIRST = "a queued run tried before a waiting session"
FOR_EVER = "the work waits for ever"
FOR_YOU = "after a sign-in the work waits for you"

BROKEN_WITHOUT = {
    Protection.STORED: WRONG,
    Protection.SAVED_WITH_THE_LINE: WRONG,
    Protection.NEWEST_START_WINS: WRONG,
    Protection.NO_TRY_WITHOUT_A_SIGN_IN: NO_SIGN_IN,
    Protection.ONE_TRY: TWO_TRIES,
    Protection.TRY_SAVED_FIRST: TWO_TRIES,
    Protection.TRY_ENDS: FOR_EVER,
    Protection.MARK_STAYS: FOR_YOU,
    Protection.SIGN_IN_HAS_A_PLACE: FOR_YOU,
    Protection.MARK_READ_FIRST: NO_SIGN_IN,
    Protection.MARKS_IN_ORDER: NO_SIGN_IN,
    Protection.CANCELLED_TRY_ENDS: FOR_EVER,
    Protection.EVERY_SIGN_OUT_WAITS: "a session is lost",
    Protection.WAITING_MAY_TRY: FOR_EVER,
    Protection.ONE_MOMENT: QUEUE_FIRST,
}


@pytest.mark.parametrize("start", [EVERY_PROBLEM, EARLIER_SIGN_IN, SIGNED_OUT_SINCE])
def test_every_order_of_sign_outs_sign_ins_tries_and_restarts_keeps_every_guarantee(
    start: State,
) -> None:
    explored = explore(Model(), start)

    assert explored.states > 10_000
    assert explored.broken == {}


@pytest.mark.parametrize(
    "start",
    [
        State(queue=1, waiting=0, resting=1, starts=2),
        State(queue=1, waiting=0, starts=2, agents=(Agent(1, is_known=False),)),
    ],
    ids=["time passes", "a session pauses"],
)
def test_reading_before_the_write_lets_a_queued_run_try_first(start: State) -> None:
    signed_in = Known(start=1, works=False, sign_in=2)
    start = start._replace(stored=signed_in, truth=signed_in)

    assert explore(Model(), start).broken == {}
    assert QUEUE_FIRST in explore(Model(without=Protection.ONE_MOMENT), start).broken


@pytest.mark.parametrize("protection", list(Protection))
def test_the_model_notices_a_missing_protection(protection: Protection) -> None:
    assert BROKEN_WITHOUT[protection] in explore(Model(without=protection), SIGNED_OUT_SINCE).broken
