from dataclasses import dataclass

from nightdokk.core.ports import (
    ActionRepositoryPort,
    ArtifactRepositoryPort,
    EventRepositoryPort,
    LimitRepositoryPort,
    ProjectRepositoryPort,
    SessionRepositoryPort,
    TokenUsageRepositoryPort,
)


@dataclass(frozen=True)
class SessionRepositories:
    sessions: SessionRepositoryPort
    events: EventRepositoryPort
    actions: ActionRepositoryPort
    usage: TokenUsageRepositoryPort
    limits: LimitRepositoryPort
    artifacts: ArtifactRepositoryPort
    projects: ProjectRepositoryPort
