from dataclasses import dataclass

from nightdokk.core.endings import ActionRepositoryPort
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
