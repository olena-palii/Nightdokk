import pytest

from session_action_model import ALL_RULES, OVER, Model, Rule, State, explore

SCENARIOS = {
    "every action": State(faults=1, restarts=1),
    "failures": State(faults=3, stop=OVER, pause=OVER),
    "restarts": State(faults=2, restarts=2, stop=OVER, pause=OVER, archive=OVER),
}
SHORTER = (State(faults=1), State(faults=1, restarts=1, stop=OVER, pause=OVER))


@pytest.mark.parametrize("name", SCENARIOS)
def test_every_order_of_steps_keeps_every_guarantee(name: str) -> None:
    explored = explore(Model(), SCENARIOS[name])

    assert explored.broken == {}
    assert explored.states > 10_000


@pytest.mark.parametrize("rule", list(Rule))
def test_the_model_notices_a_missing_rule(rule: Rule) -> None:
    model = Model(ALL_RULES - {rule})

    assert any(explore(model, start, first_only=True).broken for start in SHORTER)
