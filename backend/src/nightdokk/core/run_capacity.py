from collections.abc import Iterable

from nightdokk.core.models import OrchestratorRunState
from nightdokk.core.state_machine import SessionState

MAX_WORKING_RUNS = 3

RunLoad = tuple[OrchestratorRunState, SessionState | None]


def holds_place(run: OrchestratorRunState, step: SessionState | None) -> bool:
    if run == OrchestratorRunState.PAUSED_LIMIT:
        return step not in (None, SessionState.PAUSED_LIMIT, SessionState.WAITING_INPUT)
    return run == OrchestratorRunState.RUNNING and step != SessionState.WAITING_INPUT


def free_places(capacity: int, loads: Iterable[RunLoad]) -> int:
    return capacity - sum(holds_place(run, step) for run, step in loads)
