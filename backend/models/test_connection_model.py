import pytest

import connection_model as design
from connection_model import ALL_RULES, Model, Rule, State, explore

SHORTER = State(breaks=1, sleeps=1)
PROTECTS = {
    Rule.WAIT: design.NO_FAILURE,
    Rule.SILENCE: design.NO_FAILURE,
    Rule.ERROR_FAILS: design.NO_RETRY,
    Rule.BREAK_ONLY: design.NO_LOOP,
    Rule.NO_MAXIMUM: design.NO_FAILURE,
    Rule.MINUTE: design.HELD,
    Rule.LIMIT_TOO: design.HELD,
    Rule.UNWATCHED: design.HELD,
    Rule.NOTE_START: design.NO_FAILURE,
    Rule.KEEP_CHECKING: design.WAITS,
    Rule.HOLDS_AT_START: design.HELD,
    Rule.ANSWERED: design.HELD,
    Rule.LOOK_AGAIN: design.NO_FAILURE,
    Rule.CHECK_CLOSING: design.CLOSED_STAYS,
    Rule.CHECK_PAUSE: design.ONE_AGENT,
}


def test_every_order_of_steps_keeps_every_guarantee() -> None:
    explored = explore(Model())

    assert explored.broken == {}
    assert explored.states > 100_000


@pytest.mark.parametrize("rule", list(Rule))
def test_a_missing_rule_breaks_the_guarantee_it_protects(rule: Rule) -> None:
    guarantee = PROTECTS[rule]

    assert guarantee in explore(Model(ALL_RULES - {rule}), SHORTER, until=guarantee).broken
