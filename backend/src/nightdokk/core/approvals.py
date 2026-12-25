from collections.abc import Sequence
from uuid import UUID

from nightdokk.core.models import DomainModel, OrchestratorRun, OrchestratorRunState, Session


class OpenApproval(DomainModel):
    session_id: UUID


class ApprovalNotCurrentError(ValueError):
    pass


class ApprovalNotAppliedError(ValueError):
    pass


def open_approval(run: OrchestratorRun, steps: Sequence[Session]) -> OpenApproval | None:
    if run.state != OrchestratorRunState.WAITING_INPUT or not steps:
        return None
    return OpenApproval(session_id=steps[-1].id)


def require_open_approval(run: OrchestratorRun, steps: Sequence[Session], session_id: UUID) -> None:
    approval = open_approval(run, steps)
    if approval is None:
        raise ValueError("Orchestrator run is not waiting for approval")
    if approval.session_id != session_id:
        raise ApprovalNotCurrentError("The run is waiting for the approval of another step")


def require_moved(run: OrchestratorRun) -> None:
    if run.state == OrchestratorRunState.WAITING_INPUT:
        raise ApprovalNotAppliedError("The run could not move on yet, so approve the step again")
