import pytest

from approval_model import Model, Protection, State, explore

NO_FAILURE = State(bad_results=2)
EVERY_FAILURE = State(
    bad_results=1, outages=1, save_failures=2, start_failures=1, restarts=1, damages=1
)

NOT_APPROVED = "a step the user did not approve was passed"
BROKEN_WITHOUT = {
    Protection.NAMES_A_STEP: NOT_APPROVED,
    Protection.NAMES_THE_ATTEMPT: NOT_APPROVED,
    Protection.ONE_AT_A_TIME: "one approval started two steps",
    Protection.RUN_SAVED_FIRST: "the user is asked about a step that has not succeeded",
    Protection.REPORTS_NO_MOVE: "an approval that moved nothing was answered as a success",
    Protection.FAILS_UNREADABLE: "a run can no longer finish",
}


@pytest.mark.parametrize("start", [NO_FAILURE, EVERY_FAILURE], ids=["none", "every failure"])
def test_every_order_of_approvals_keeps_every_guarantee(start: State) -> None:
    explored = explore(Model(), start)

    assert explored.states > 100
    assert explored.broken == {}


@pytest.mark.parametrize("protection", list(Protection))
def test_the_model_notices_a_missing_protection(protection: Protection) -> None:
    assert BROKEN_WITHOUT[protection] in explore(Model(without=protection), EVERY_FAILURE).broken
