import pytest

from queue_hold_model import Model, Protection, State, explore

EVERY_PROBLEM = State(sign_outs=2, limits=2, full_disks=1)

BROKEN_WITHOUT = {
    Protection.SIGN_IN_HOLDS: "a run started before the wait after a sign-in failure was over",
    Protection.ONE_TRY: "two runs tried a sign-in that is known to be broken",
    Protection.WAIT_ENDS: "the queue waits for ever",
    Protection.LIMIT_HOLDS: "a run started into a known limit",
    Protection.PAUSED_FIRST: "more runs work than there are places",
    Protection.SAVED_ENDINGS: "a run started before the wait after a sign-in failure was over",
    Protection.FAILED_RESUME_HOLDS: "more runs work than there are places",
    Protection.COUNT_RESUMED: "more runs work than there are places",
    Protection.FRESH_CHECK: "a run started on a full disk",
}


def test_every_order_of_shared_problems_keeps_every_guarantee() -> None:
    explored = explore(Model(), EVERY_PROBLEM)

    assert explored.states > 1000
    assert explored.broken == {}


@pytest.mark.parametrize("protection", list(Protection))
def test_the_model_notices_a_missing_protection(protection: Protection) -> None:
    assert BROKEN_WITHOUT[protection] in explore(Model(without=protection), EVERY_PROBLEM).broken
