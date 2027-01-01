from collections.abc import Mapping
from pathlib import Path, PurePosixPath

from nightdokk.adapters.agent_files import EmptyFolder, LockedPath, ReadOnlyFile, StateVolume

AGY_SETTINGS_DIR = "/opt/nightdokk"
AGY_STATE = StateVolume("nightdokk-antigravity-state", PurePosixPath("/home/agent/.gemini"))
LOCKED_FILES: Mapping[str, str] = {
    "hooks.json": "{}",
    "settings.json": "{}",
    "config/hooks.json": "{}",
    "config/config.json": "{}",
    "config/plugins.json": "{}",
    "config/plugins.txt": "",
    "config/agents.json": "{}",
    "config/agents.txt": "",
    "antigravity-cli/hooks.json": "{}",
    "antigravity-cli/settings.json": "{}",
    "antigravity-cli/secplugins/config.json": "{}",
}
LOCKED_FOLDERS = ("plugins", "config/plugins", "config/agents", "antigravity-cli/plugins")
WORKSPACE_FOLDERS = (".agents", ".agent", "_agents", "_agent")
WORKSPACE_CONFIG = (
    "hooks.json",
    "settings.json",
    "config.json",
    "plugins",
    "plugins.json",
    "plugins.txt",
    "agents",
    "agents.json",
    "agents.txt",
)


class AntigravityFiles:
    state = AGY_STATE

    def locked_paths(self) -> tuple[LockedPath, ...]:
        files = (ReadOnlyFile(AGY_STATE.folder / path, text) for path, text in LOCKED_FILES.items())
        return (*files, *(EmptyFolder(AGY_STATE.folder / path) for path in LOCKED_FOLDERS))

    def workspace_problem(self, workspace: Path) -> str | None:
        candidates = [
            *(Path(folder, name) for folder in WORKSPACE_FOLDERS for name in WORKSPACE_CONFIG),
            Path(".gemini", "config.json"),
        ]
        found = [str(path) for path in candidates if (workspace / path).exists()]
        if not found:
            return None
        return (
            "agy would load hooks, plugins, agents or settings from the clone, which could turn "
            f"its web tools back on: {', '.join(found)}. Remove them from the branch to run agy."
        )
