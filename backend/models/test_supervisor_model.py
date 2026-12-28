import pytest

from supervisor_model import Model, Protection, explore


def test_every_order_of_steps_ends_with_no_process_left() -> None:
    explored = explore(Model())

    assert explored.states > 50
    assert explored.broken == set()


@pytest.mark.parametrize(
    ("protection", "problem"),
    [
        (Protection.NO_LAUNCH_AFTER_STOP, "a stop is ignored"),
        (Protection.WAIT_FOR_THE_OLD_ONE, "two backends run"),
        (Protection.END_AN_UNHEALTHY_ONE, "a backend is left behind"),
        (Protection.KILL_AT_THE_DEADLINE, "only the user can end it"),
        (Protection.PREPARE_BEFORE_THE_DEADLINE, "only the user can end it"),
        (Protection.END_THE_CHILDREN_TOO, "a child of an old backend runs"),
        (Protection.LIMIT_RESTARTS, "it restarts without a limit"),
        (Protection.LIMIT_CRASHES, "it starts again after crashes without a limit"),
        (Protection.END_THE_BUILD_TOO, "a build is left behind"),
        (Protection.WAIT_FOR_THE_PAGES, "old pages are shown with a new backend"),
    ],
)
def test_the_model_notices_a_missing_protection(protection: Protection, problem: str) -> None:
    assert problem in explore(Model(without=protection)).broken
