import re
from pathlib import Path, PurePosixPath

import pytest

from nightdokk.adapters.agent_files import EmptyFolder, ReadOnlyFile
from nightdokk.adapters.agent_files.antigravity import AntigravityFiles
from nightdokk.adapters.agent_files.by_provider import AGENT_FILES
from nightdokk.adapters.agent_files.claude import ClaudeFiles
from nightdokk.adapters.agent_files.codex import CodexFiles

CODEX = CodexFiles()
CLAUDE = ClaudeFiles()
ANTIGRAVITY = AntigravityFiles()
SIGN_IN_SCRIPT = Path(__file__).resolve().parents[2] / "scripts" / "auth-status.mjs"


def test_the_sign_in_script_writes_to_the_volumes_that_the_containers_mount() -> None:
    script = SIGN_IN_SCRIPT.read_text(encoding="utf-8")
    written = re.findall(r"(\w+): \{\s+volume: '([^']+)',\s+target: '([^']+)'", script)
    assert written == [
        (provider, files.state.name, str(files.state.folder))
        for provider, files in AGENT_FILES.items()
    ]


def test_agy_config_in_the_state_volume_is_locked_for_every_launch() -> None:
    files = {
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
    folders = ("plugins", "config/plugins", "config/agents", "antigravity-cli/plugins")
    state = PurePosixPath("/home/agent/.gemini")
    assert set(ANTIGRAVITY.locked_paths()) == {
        *(ReadOnlyFile(state / name, content) for name, content in files.items()),
        *(EmptyFolder(state / name) for name in folders),
    }
    assert CLAUDE.locked_paths() == CODEX.locked_paths() == ()


@pytest.mark.parametrize(
    "path",
    [
        ".agents/hooks.json",
        ".agent/hooks.json",
        "_agents/hooks.json",
        "_agent/hooks.json",
        ".agents/plugins/x/plugin.json",
        "_agent/plugins.json",
        ".agent/settings.json",
        ".gemini/config.json",
    ],
)
def test_a_workspace_with_agy_config_is_refused(tmp_path: Path, path: str) -> None:
    (tmp_path / path).parent.mkdir(parents=True, exist_ok=True)
    (tmp_path / path).write_text("{}", encoding="utf-8")
    problem = ANTIGRAVITY.workspace_problem(tmp_path)
    assert problem is not None
    assert path.split("/x/")[0] in problem
    assert CLAUDE.workspace_problem(tmp_path) is None


def test_rules_and_skills_in_the_workspace_are_allowed(tmp_path: Path) -> None:
    (tmp_path / ".agents" / "rules").mkdir(parents=True)
    (tmp_path / ".agents" / "skills").mkdir()
    assert ANTIGRAVITY.workspace_problem(tmp_path) is None
