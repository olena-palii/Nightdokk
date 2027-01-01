from hypothesis import given
from hypothesis import strategies as st

from nightdokk.core.models import OrchestratorRunState
from nightdokk.core.run_capacity import RunLoad, free_places, holds_place
from nightdokk.core.state_machine import SessionState

LOADS = st.lists(
    st.tuples(
        st.sampled_from(list(OrchestratorRunState)),
        st.none() | st.sampled_from(list(SessionState)),
    )
)
CAPACITY = st.integers(min_value=0, max_value=50)


@given(LOADS, CAPACITY)
def test_free_places_are_the_capacity_minus_the_runs_that_work(
    loads: list[RunLoad], capacity: int
) -> None:
    assert free_places(capacity, loads) == capacity - len(
        [1 for run, step in loads if holds_place(run, step)]
    )


@given(LOADS, LOADS, CAPACITY)
def test_runs_that_hold_no_place_never_change_the_free_places(
    loads: list[RunLoad], others: list[RunLoad], capacity: int
) -> None:
    idle = [load for load in others if not holds_place(*load)]
    assert free_places(capacity, [*loads, *idle]) == free_places(capacity, loads)


@given(st.none() | st.sampled_from(list(SessionState)))
def test_a_run_holds_a_place_unless_it_or_its_step_waits(
    step: SessionState | None,
) -> None:
    for run in OrchestratorRunState:
        idle: dict[OrchestratorRunState, set[SessionState | None]] = {
            OrchestratorRunState.RUNNING: {SessionState.WAITING_INPUT},
            OrchestratorRunState.PAUSED_LIMIT: {
                None,
                SessionState.WAITING_INPUT,
                SessionState.PAUSED_LIMIT,
            },
        }
        assert holds_place(run, step) == (run in idle and step not in idle[run])
