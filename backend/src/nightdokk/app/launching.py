from dataclasses import dataclass
from pathlib import Path

from nightdokk.app.egress import manifest_names
from nightdokk.app.workspaces import UnsafeWorkspaceError
from nightdokk.core.egress import egress_policy
from nightdokk.core.models import Session
from nightdokk.core.ports import ContainerSpec, ProviderPort


@dataclass(frozen=True)
class LaunchPlace:
    repository: Path
    remote_url: str | None
    workspace: Path
    artifacts: Path
    image: str


def container_spec(
    session: Session, provider: ProviderPort, command: tuple[str, ...], place: LaunchPlace
) -> ContainerSpec:
    if (problem := provider.workspace_problem(place.workspace)) is not None:
        raise UnsafeWorkspaceError(problem)
    return ContainerSpec(
        session.id,
        session.node_id,
        place.image,
        place.workspace,
        place.artifacts,
        command,
        provider=session.provider,
        egress=egress_policy(
            provider.api_hosts, place.remote_url, manifest_names(place.repository)
        ),
        locked=provider.locked_paths(),
        needs_graphics=session.needs_graphics,
    )
