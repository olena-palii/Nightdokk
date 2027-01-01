from pathlib import Path, PurePosixPath

from nightdokk.adapters.agent_files import LockedPath, StateVolume


class CodexFiles:
    state = StateVolume("nightdokk-codex-state", PurePosixPath("/home/agent/.codex"))

    def locked_paths(self) -> tuple[LockedPath, ...]:
        return ()

    def workspace_problem(self, workspace: Path) -> str | None:
        return None
