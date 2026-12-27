import pytest

from update_start_model import Model, Protection, Shown, explore


def test_every_order_of_requests_and_crashes_keeps_one_update_and_tells_the_truth() -> None:
    explored = explore(Model())

    assert explored.states > 500
    assert explored.broken == set()
    assert explored.shown == set(Shown)


@pytest.mark.parametrize(
    ("protection", "problem"),
    [
        (Protection.LOCK_THE_COMMAND, "two updates prepare a version"),
        (Protection.A_SESSION_OF_ITS_OWN, "a restart ends the update"),
        (Protection.LOOK_AT_THE_LOCK, "progress is shown for ever"),
        (Protection.REFUSE_DURING_A_SWITCH, "a switch under way is replaced"),
        (Protection.COMPARE_THE_RUNNING_COMMIT, "success is shown by the old version"),
        (Protection.GIVE_UP_WAITING_FOR_A_SWITCH, "progress is shown for ever"),
    ],
)
def test_the_model_notices_a_missing_protection(protection: Protection, problem: str) -> None:
    assert problem in explore(Model(without=frozenset({protection}))).broken
