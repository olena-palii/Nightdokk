import pytest

from sign_in_model import Agent, Known, Model, Protection, State, explore

EVERY_PROBLEM = State(queue=1, singles=1, sign_outs=1, crashes=1, lost_marks=1, pauses=1)
EARLIER_SIGN_IN = EVERY_PROBLEM._replace(
    waiting=0, starts=1, mark=True, is_told=True, truth=Known(sign_in=1)
)
SIGNED_OUT_SINCE = EARLIER_SIGN_IN._replace(signed_in=False, is_told=False)
OVERLOADS = State(
    waiting=0,
    places=3,
    overloads=3,
    crashes=1,
    starts=3,
    agents=(Agent(1, True), Agent(2, True), Agent(3, True, is_proven=True)),
)
OVERLOAD_AND_SIGN_OUT = State(queue=1, overloads=2, sign_outs=1, crashes=1)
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
TOO_MANY = "too many agents started at once after an overload"
NEEDLESS = "work waits although the overload lets it start"
OVERLOAD_BROKEN_WITHOUT = {
    Protection.PAUSE: "held work started right after an overload",
    Protection.FEWER_STARTS: TOO_MANY,
    Protection.ONCE_A_BURST: "fewer agents may start than the overload asks for",
    Protection.STAYS_KNOWN: "fewer agents may start than the overload asks for",
    Protection.ASKED_AGAIN: "an agent started although an overload came before it",
    Protection.NEVER_ZERO: "no agent may start any more",
    Protection.MORE_AGAIN: "fewer agents may start than the overload asks for",
    Protection.PACE_STORED: TOO_MANY,
    Protection.PROOF_MAKES_ROOM: NEEDLESS,
    Protection.PACE_FIRST: FOR_EVER,
}


@pytest.mark.parametrize(
    "start",
    [EVERY_PROBLEM, EARLIER_SIGN_IN, SIGNED_OUT_SINCE, OVERLOADS, OVERLOAD_AND_SIGN_OUT],
)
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


@pytest.mark.parametrize("protection", list(BROKEN_WITHOUT))
def test_the_model_notices_a_missing_protection(protection: Protection) -> None:
    assert BROKEN_WITHOUT[protection] in explore(Model(without=protection), SIGNED_OUT_SINCE).broken


@pytest.mark.parametrize("protection", list(OVERLOAD_BROKEN_WITHOUT))
def test_the_model_notices_a_missing_protection_after_an_overload(protection: Protection) -> None:
    start = OVERLOAD_AND_SIGN_OUT if protection is Protection.PACE_FIRST else OVERLOADS
    broken = explore(Model(without=protection), start).broken

    assert OVERLOAD_BROKEN_WITHOUT[protection] in broken


def test_every_protection_is_switched_off_once() -> None:
    assert {*BROKEN_WITHOUT, *OVERLOAD_BROKEN_WITHOUT} == set(Protection)
