import pytest

from leftover_model import Model, Protection, State, explore

FAILURES = State(failures=3, restarts=1)


def test_nothing_is_left_behind_and_nothing_needed_is_removed() -> None:
    explored = explore(Model(), FAILURES)

    assert explored.states > 1_000
    assert explored.broken == {}


@pytest.mark.parametrize("protection", list(Protection))
def test_the_model_notices_a_missing_protection(protection: Protection) -> None:
    assert explore(Model(without=protection), FAILURES).broken
