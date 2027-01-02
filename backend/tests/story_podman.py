import os
import subprocess
from collections.abc import Callable, Iterator
from contextlib import suppress
from dataclasses import dataclass, field, replace
from pathlib import Path
from typing import Literal
from uuid import UUID

from nightdokk.adapters.vcs import GitVcsAdapter
from nightdokk.core.connection import StartRefusedError
from nightdokk.core.models import NetworkBlockedPayload
from nightdokk.core.ports import (
    ContainerInfo,
    ContainerSpec,
    FetchedBranch,
    NodeTimeoutError,
)
from story_turns import StoryTurns
from support import GIT

type Trouble = Literal["refused", "no answer"]
type Change = Callable[[ContainerInfo], ContainerInfo]

STOPPED = 137


@dataclass
class _Container:
    info: ContainerInfo
    spec: ContainerSpec
    said: list[str] = field(default_factory=list[str])


class StoryPodman:
    def __init__(self, turns: StoryTurns) -> None:
        self.turns = turns
        self.requests: list[dict[str, object]] = []
        self.is_gone = False
        self.held: set[str] = set()
        self.troubles: dict[str, Trouble] = {}
        self._containers: dict[str, _Container] = {}
        self._created = 0
        self._commits = 0

    def request(self, name: str, about: object) -> Trouble | None:
        self.turns.pause("ask")
        self.requests.append({name: about})
        self.turns.pause(name, lambda: name not in self.held)
        self._require_podman()
        trouble = self.troubles.pop(name, None)
        if trouble == "refused":
            raise RuntimeError(f"Podman refused: {name}")
        return trouble

    def _require_podman(self) -> None:
        if self.is_gone:
            raise RuntimeError("Cannot connect to Podman")

    def _change(self, container_id: str, change: Change) -> None:
        if (found := self._containers.get(container_id)) is not None:
            found.info = change(found.info)

    def _act(self, name: str, container_id: str, change: Change) -> None:
        trouble = self.request(name, container_id)
        self._change(container_id, change)
        if trouble is not None:
            raise NodeTimeoutError

    def is_available(self) -> bool:
        self.turns.pause("look")
        return not self.is_gone

    def has_image(self, image: str) -> bool | None:
        return None if self.is_gone else True

    def workspace_problem(self, provider: str, workspace: Path) -> str | None:
        return None

    def check_disk_space_bytes(self, path: Path) -> int:
        return 10**10

    def start_container(self, spec: ContainerSpec) -> str:
        container_id = self._create(spec)
        if not spec.may_start():
            self.discard_container(container_id)
            raise StartRefusedError
        try:
            self._act(
                "start",
                container_id,
                lambda info: replace(info, running=True, started=True, exit_code=None),
            )
        except RuntimeError:
            with suppress(RuntimeError):
                self.discard_container(container_id)
            raise
        return container_id

    def _create(self, spec: ContainerSpec) -> str:
        order = {
            "owner": {
                "kind": "check" if spec.provider is None else "session",
                "id": str(spec.session_id),
            },
            "provider": spec.provider,
            "command": list(spec.command),
            "needs_graphics": spec.needs_graphics,
        }
        trouble = self.request("create", order)
        self._created += 1
        container_id = f"container-{self._created}"
        info = ContainerInfo(
            container_id, spec.session_id, spec.node_id, False, 0, network_open=True, started=False
        )
        self._containers[container_id] = _Container(info, spec)
        if trouble is not None:
            raise NodeTimeoutError
        return container_id

    def stop_container(self, container_id: str) -> None:
        self._act("stop", container_id, lambda info: _exited(info, STOPPED))

    def remove_container(self, container_id: str) -> None:
        trouble = self.request("remove", container_id)
        found = self._containers.get(container_id)
        if found is not None and found.info.running:
            raise RuntimeError("podman does not remove a running container")
        self._containers.pop(container_id, None)
        if trouble is not None:
            raise NodeTimeoutError

    def discard_container(self, container_id: str) -> None:
        trouble = self.request("discard", container_id)
        self._containers.pop(container_id, None)
        if trouble is not None:
            raise NodeTimeoutError

    def release_network(self, container_id: str) -> NetworkBlockedPayload | None:
        self._act("release_network", container_id, lambda info: replace(info, network_open=False))
        return None

    def remove_abandoned_networks(self) -> None:
        self._require_podman()

    def inspect_container(self, container_id: str) -> ContainerInfo:
        self._require_podman()
        if container_id not in self._containers:
            raise RuntimeError("no such container")
        return self._containers[container_id].info

    def list_managed_containers(self) -> list[ContainerInfo]:
        self._require_podman()
        return [found.info for found in self._containers.values()]

    def stream_logs(self, container_id: str) -> Iterator[str]:
        read = 0
        while True:
            self.turns.pause("read the log", lambda at=read: self._has_news(container_id, at))
            self._require_podman()
            found = self._containers.get(container_id)
            if found is None:
                raise RuntimeError("no such container")
            if read == len(found.said):
                return
            read += 1
            yield f"{found.said[read - 1]}\n"

    def _has_news(self, container_id: str, read: int) -> bool:
        found = self._containers.get(container_id)
        if self.is_gone or found is None or not found.info.running:
            return True
        return read < len(found.said)

    def read_ended_log(self, container_id: str, max_bytes: int) -> Iterator[str]:
        yield from list(self.stream_logs(container_id))

    def _running(self, container_id: str) -> _Container:
        found = self._containers.get(container_id)
        if found is None or not found.info.running:
            raise ValueError(f"{container_id} does not run, so it can say and do nothing")
        return found

    def says(self, container_id: str, lines: tuple[str, ...]) -> None:
        self._running(container_id).said.extend(lines)

    def commits(self, container_id: str, subject: str) -> None:
        workspace = self._running(container_id).spec.workspace
        identity = ("-c", "user.name=Agent", "-c", "user.email=agent@example.com")
        commit = (GIT, *identity, "commit", "--allow-empty", "-m", subject)
        self._commits += 1
        date = f"{1_796_947_200 + self._commits} +0000"
        dates = {"GIT_AUTHOR_DATE": date, "GIT_COMMITTER_DATE": date}
        subprocess.run(
            commit, cwd=workspace, check=True, capture_output=True, env=os.environ | dates
        )

    def exits(self, container_id: str, code: int) -> None:
        self._running(container_id)
        self._change(container_id, lambda info: _exited(info, code))

    def provider_of(self, container_id: str) -> str | None:
        return self._containers[container_id].spec.provider


def _exited(info: ContainerInfo, code: int) -> ContainerInfo:
    return replace(info, running=False, exit_code=code) if info.running else info


class StoryGit(GitVcsAdapter):
    def __init__(self, git_binary: Path, podman: StoryPodman) -> None:
        super().__init__(git_binary)
        self._podman = podman

    def _request(self, name: str, about: dict[str, object]) -> Trouble | None:
        return self._podman.request(name, about)

    def create_isolated_clone(self, source_path: Path, branch_name: str, target_dir: Path) -> None:
        trouble = self._request("clone", {"workspace": _owner(target_dir), "branch": branch_name})
        super().create_isolated_clone(source_path, branch_name, target_dir)
        if trouble is not None:
            raise NodeTimeoutError

    def clone_commit(self, source_path: Path, commit: str, target_dir: Path) -> None:
        trouble = self._request("clone_commit", {"check": _owner(target_dir), "commit": commit})
        super().clone_commit(source_path, commit, target_dir)
        if trouble is not None:
            raise NodeTimeoutError

    def fetch_branch(
        self, target_repo: Path, source_clone: Path, branch_name: str, checked: str | None = None
    ) -> FetchedBranch:
        about: dict[str, object] = {"workspace": _owner(source_clone), "branch": branch_name}
        trouble = self._request("fetch", about)
        fetched = super().fetch_branch(target_repo, source_clone, branch_name, checked)
        if trouble is not None:
            raise NodeTimeoutError
        return fetched


def _owner(workspace: Path) -> str:
    return str(UUID(workspace.parent.name))
