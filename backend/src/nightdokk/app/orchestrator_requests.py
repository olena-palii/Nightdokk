from collections.abc import Callable
from uuid import UUID

from nightdokk.app.orchestrator_runner import OrchestratorRunner
from nightdokk.core.models import OrchestratorRun
from nightdokk.core.orchestrator import OrchestratorSpec


class WorkflowRequests:
    def __init__(
        self, runner: OrchestratorRunner, load_yaml: Callable[[str], OrchestratorSpec]
    ) -> None:
        self._runner = runner
        self._load_yaml = load_yaml

    def start(self, yaml: str, project_id: UUID, source_ref: str | None) -> OrchestratorRun:
        return self._runner.start(self._load_yaml(yaml), project_id, source_ref)

    def get_run(self, run_id: UUID) -> OrchestratorRun:
        return self._runner.get_run(run_id)

    def approve(self, run_id: UUID, session_id: UUID) -> OrchestratorRun:
        return self._runner.approve(run_id, session_id)

    def cancel(self, run_id: UUID) -> OrchestratorRun:
        return self._runner.cancel(run_id)
