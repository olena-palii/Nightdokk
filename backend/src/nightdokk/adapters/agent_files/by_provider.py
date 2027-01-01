from collections.abc import Mapping

from nightdokk.adapters.agent_files import AgentFilesPort
from nightdokk.adapters.agent_files.antigravity import AntigravityFiles
from nightdokk.adapters.agent_files.claude import ClaudeFiles
from nightdokk.adapters.agent_files.codex import CodexFiles

AGENT_FILES: Mapping[str, AgentFilesPort] = {
    "claude": ClaudeFiles(),
    "codex": CodexFiles(),
    "antigravity": AntigravityFiles(),
}
