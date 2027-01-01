from nightdokk.core.state_machine import (
    ALLOWED_TRANSITIONS,
    TERMINAL_STATES,
    SessionState,
)

ALL_STATES = list(SessionState)


def test_every_state_has_transition_entry() -> None:
    assert set(ALLOWED_TRANSITIONS.keys()) == set(ALL_STATES)


def test_only_finished_work_can_go_on_after_its_end() -> None:
    onward = {state: ALLOWED_TRANSITIONS[state] for state in TERMINAL_STATES}
    assert onward == {
        SessionState.COMPLETED: {SessionState.RUNNING},
        SessionState.FAILED: frozenset(),
        SessionState.CANCELLED: frozenset(),
    }
