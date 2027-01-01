import pytest

from limit_wait_model import EARLY, MOVED, REOPENED, STUCK, TWICE, Model, Rule, explore


def test_every_order_of_waiting_and_learning_keeps_the_guarantees() -> None:
    explored = explore(Model())

    assert explored.states > 1_000
    assert explored.broken == set()


@pytest.mark.parametrize(
    ("rule", "problem"),
    [
        (Rule.LOOK_FIRST, EARLY),
        (Rule.SAME_PAUSE, REOPENED),
        (Rule.HOURLY_ONLY, MOVED),
        (Rule.START_DUE, STUCK),
        (Rule.STILL_TO_COME, TWICE),
    ],
)
def test_the_model_notices_a_missing_rule(rule: Rule, problem: str) -> None:
    assert problem in explore(Model(without=rule)).broken
