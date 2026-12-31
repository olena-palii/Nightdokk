import pytest

import session_action_model as design
from session_action_model import ALL_RULES, OVER, Model, Rule, State, explore

SCENARIOS = {
    "every action": State(faults=1, restarts=1),
    "failures": State(faults=3, stop=OVER, pause=OVER),
    "restarts": State(faults=1, restarts=2, stop=OVER, pause=OVER),
}
RACE = State(faults=1, restarts=1, stop=OVER, pause=OVER)
SHORTER = (State(faults=1), State(faults=1, restarts=1, stop=OVER, pause=OVER))
PROTECTS = {
    Rule.ONE_EXECUTOR: design.AT_ONCE,
    Rule.SAVED_ACTION: design.CANCEL_KEPT,
    Rule.KEPT_ACTION: design.WAITS,
    Rule.CANCEL_STAYS: design.CANCEL_WAITS,
    Rule.ARCHIVE_STAYS: design.ARCHIVE_WAITS,
    Rule.SAME_ACTION: design.CANCEL_WAITS,
    Rule.CHECK_BEFORE_CALL: design.REPLACED,
    Rule.RESUME_A_LIMIT: design.BY_ITSELF,
    Rule.CHECK_STATE: design.CHANGED,
    Rule.CHECK_CONTAINER: design.CHANGED,
    Rule.STOP_FIRST: design.ONLY_WORKING,
    Rule.FIND_BY_LABEL: design.TWO_AGENTS,
    Rule.FIND_BY_ACTION: design.HANDED_ONCE,
    Rule.TIME_LIMITS: design.WAITS,
    Rule.CREATE_THEN_START: design.TWO_AGENTS,
    Rule.REMOVE_CREATED: design.LEFT,
    Rule.START_ONCE: design.HANDED_ONCE,
    Rule.KEEP_TRYING: design.GIVEN_UP,
    Rule.GIVE_UP_UNSTARTED: design.DELIVERED,
    Rule.CLEANUP: design.LEFT,
}


@pytest.mark.parametrize("name", SCENARIOS)
def test_every_order_of_steps_keeps_every_guarantee(name: str) -> None:
    explored = explore(Model(), SCENARIOS[name])

    assert explored.broken == {}
    assert explored.states > 10_000


def test_a_resume_and_a_message_at_the_same_time_keep_every_guarantee() -> None:
    explored = explore(Model(messages_race=True), RACE)

    assert explored.broken == {}
    assert explored.states > 10_000


@pytest.mark.parametrize("rule", list(Rule))
def test_a_missing_rule_breaks_the_guarantee_it_protects(rule: Rule) -> None:
    model, guarantee = Model(ALL_RULES - {rule}), PROTECTS[rule]

    assert any(guarantee in explore(model, start, until=guarantee).broken for start in SHORTER)
