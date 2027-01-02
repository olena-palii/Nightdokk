import pytest

from every_order import Explored, Guarantees, explore
from log_rest_model import PRINTED, Model, Protection, State, always, in_the_end

BREAKS = State(breaks=1)
NEVER_ENDS = State(never_ends_live=True, breaks=1)
CANCELLED = State(cancels=1)
SLIPS = State(slips=1)
NEVER_ANSWERS = State(never_answers=True)
ENDS_EARLY = State(early_ends=1)
FROM_BEFORE = State(is_old=True, log=PRINTED[:2], saved=("same", "warning"), breaks=1)

ONCE = "every line is saved once, whole and in order"
MISSING = "no line is missing, or Nightdokk says so"
BROKEN_WITHOUT = {
    Protection.END_INTERRUPTS: (NEVER_ANSWERS, "the reading comes to an end"),
    Protection.OUTPUTS_APART: (BREAKS, ONCE),
    Protection.OLD_ONES_TOGETHER: (FROM_BEFORE, ONCE),
    Protection.STILL_RUNS: (BREAKS, ONCE),
    Protection.ASKED_AFTERWARDS: (BREAKS, ONCE),
    Protection.REST_READ: (BREAKS, MISSING),
    Protection.END_ASKED: (NEVER_ENDS, "the reading comes to an end"),
    Protection.END_AWAITED: (ENDS_EARLY, "the reading is over only after the container has ended"),
    Protection.LINES_COUNTED: (BREAKS, ONCE),
    Protection.PARTS_HELD_BACK: (BREAKS, ONCE),
    Protection.FROM_SAVED_PLACE: (BREAKS, ONCE),
    Protection.COMPARED: (SLIPS, MISSING),
    Protection.NOT_REMOVED_EARLY: (
        BREAKS,
        "no container is removed before its last line is read",
    ),
}


def _explored(model: Model, start: State) -> Explored:
    return explore(model, start, Guarantees(always, in_the_end))


@pytest.mark.parametrize(
    "start",
    [BREAKS, NEVER_ENDS, CANCELLED, SLIPS, ENDS_EARLY, NEVER_ANSWERS, FROM_BEFORE],
    ids=[
        "breaks",
        "a live reading without an end",
        "cancelled",
        "slips",
        "ends early",
        "a question without an answer",
        "from before",
    ],
)
def test_every_order_of_steps_saves_every_line_once(start: State) -> None:
    explored = _explored(Model(), start)

    assert explored.states > 300
    assert explored.broken == {}


@pytest.mark.parametrize("protection", list(Protection))
def test_the_model_notices_a_missing_protection(protection: Protection) -> None:
    start, guarantee = BROKEN_WITHOUT[protection]

    assert guarantee in _explored(Model(without=protection), start).broken
