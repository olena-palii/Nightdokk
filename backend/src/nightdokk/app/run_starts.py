from pathlib import Path

from nightdokk.app.orchestrator_runner import OrchestratorRunner
from nightdokk.core.models import OrchestratorRun
from nightdokk.core.ports import ProjectRepositoryPort
from nightdokk.core.run_start import MAX_TAG, MAX_TAGS, built_in_workflow, normalize_tags


class RunStarter:
    def __init__(
        self, runner: OrchestratorRunner, projects: ProjectRepositoryPort, home: Path
    ) -> None:
        self._runner = runner
        self._projects = projects
        self._home = home

    def start(self, task: str, tags: list[str]) -> OrchestratorRun:
        text = task.strip()
        if not text:
            raise ValueError("The task must not be empty")
        names = normalize_tags(tags)
        if len(names) > MAX_TAGS or any(len(name) > MAX_TAG for name in names):
            raise ValueError(f"Use at most {MAX_TAGS} tags of at most {MAX_TAG} characters")
        project = next(
            (item for item in self._projects.list_projects() if item.repo_path == self._home),
            None,
        )
        if project is None:
            raise LookupError("Nightdokk has no project to run in")
        return self._runner.start(built_in_workflow(text), project.id, None, names)
