from pathlib import Path, PurePosixPath

from nightdokk.adapters.agent_files import LockedPath, StateVolume


class ClaudeFiles:
    state = StateVolume("nightdokk-claude-state", PurePosixPath("/home/agent/.claude"))

    def locked_paths(self) -> tuple[LockedPath, ...]:
        return ()

    def workspace_problem(self, workspace: Path) -> str | None:
        return None
