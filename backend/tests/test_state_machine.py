from nightdokk.core.state_machine import (
    ALLOWED_TRANSITIONS,
    TERMINAL_STATES,
    SessionState,
)

ALL_STATES = list(SessionState)


def test_every_state_has_transition_entry() -> None:
    assert set(ALLOWED_TRANSITIONS.keys()) == set(ALL_STATES)


def test_terminal_states_have_no_outgoing_transitions() -> None:
    for state in TERMINAL_STATES:
        assert ALLOWED_TRANSITIONS[state] == frozenset()
