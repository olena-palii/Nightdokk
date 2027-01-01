import pytest

from every_order import explore
from merge_model import GUARANTEES, Model, Protection, State

EVERY_FAILURE = State(failures=2, restarts=1)
BROKEN_WITHOUT = {
    Protection.READS_FIRST: "a merge was sent twice",
    Protection.NAMES_THE_COMMIT: "a commit was merged that you did not approve",
    Protection.CANCEL_IS_ONE_STEP: "a pull request was merged after its run was cancelled",
    Protection.MARKS_BEFORE_SENDING: "a pull request was merged after its run was cancelled",
    Protection.ENDS_WITH_THE_ROUND: "an approval merged the work of a later round",
    Protection.GIVES_WAY: "an approval waits for ever",
    Protection.TRIES_AGAIN: "an approval waits for ever",
}


@pytest.mark.parametrize("start", [State(), EVERY_FAILURE], ids=["none", "every failure"])
def test_every_order_of_a_merge_keeps_every_guarantee(start: State) -> None:
    explored = explore(Model(), start, GUARANTEES)

    assert explored.states > 100
    assert explored.broken == {}


@pytest.mark.parametrize("protection", list(Protection))
def test_the_model_notices_a_missing_protection(protection: Protection) -> None:
    broken = explore(Model(without=protection), EVERY_FAILURE, GUARANTEES).broken

    assert BROKEN_WITHOUT[protection] in broken
