from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from uuid import UUID

from nightdokk.core.endings import ActionRepositoryPort
from nightdokk.core.models import Session
from nightdokk.core.ports import (
    ArtifactRepositoryPort,
    EventRepositoryPort,
    ProjectRepositoryPort,
    SessionRepositoryPort,
    TokenUsageRepositoryPort,
)
from nightdokk.core.provider_limits import LimitRepositoryPort
from nightdokk.core.sign_ins import SignInRepositoryPort


@dataclass(frozen=True)
class SessionRepositories:
    sessions: SessionRepositoryPort
    events: EventRepositoryPort
    actions: ActionRepositoryPort
    usage: TokenUsageRepositoryPort
    limits: LimitRepositoryPort
    artifacts: ArtifactRepositoryPort
    projects: ProjectRepositoryPort
    sign_ins: SignInRepositoryPort
    copy_for_run: Callable[[UUID], Path | None] = lambda _: None

    def folder_of(self, session: Session) -> Path:
        run = session.orchestrator
        copy = None if run is None else self.copy_for_run(run.run_id)
        return copy or self.projects.get_project(session.project_id).repo_path
