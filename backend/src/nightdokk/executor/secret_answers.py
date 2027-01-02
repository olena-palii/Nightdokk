from collections.abc import Iterable
from pathlib import Path
from typing import Any

from nightdokk.adapters.gitleaks import Gitleaks
from nightdokk.adapters.vcs import GitVcsAdapter
from nightdokk.core import ports
from nightdokk.executor.channel import Call, Handler
from nightdokk.executor.errors import NotReadyError
from nightdokk.executor.folders import DataFolder, ProjectFolders
from nightdokk.executor.git_messages import (
    FoundSecret,
    FoundSecrets,
    ProjectPlace,
    SecretReport,
    SecretSearch,
    TextSearch,
)
from nightdokk.executor.handlers import answering, sending
from nightdokk.executor.messages import Availability, Nothing


class SecretAnswers:
    def __init__(
        self, git_binary: Path, search: Gitleaks, data: DataFolder, projects: ProjectFolders
    ) -> None:
        self._vcs = GitVcsAdapter(git_binary)
        self._search = search
        self._data = data
        self._projects = projects

    @property
    def handlers(self) -> tuple[Handler[Any, Any], ...]:
        return (
            answering("secrets.check", Nothing, Availability, self._check),
            sending("secrets.find_in_branch", SecretSearch, SecretReport, self._find_in_branch),
            sending("secrets.find_in_texts", TextSearch, FoundSecrets, self._find_in_texts),
        )

    def _check(self, _question: Nothing) -> Availability:
        return Availability(available=self._search.is_ready())

    def _require_search(self) -> None:
        if not self._search.is_ready():
            raise NotReadyError("The search for secrets is not installed")

    def _folder_of(self, project: ProjectPlace) -> Path:
        try:
            return self._projects.find(project)
        except NotReadyError as exc:
            raise ports.NodeUnavailableError from exc

    def _find(self, texts: Iterable[ports.AddedText], call: Call) -> tuple[FoundSecret, ...]:
        found = self._search.find(texts, call.is_stopped)
        return tuple(FoundSecret(rule=secret.rule, where=secret.where) for secret in found)

    def _find_in_branch(self, question: SecretSearch, call: Call) -> SecretReport:
        folder = self._folder_of(question.project)
        self._require_search()
        workspace = self._data.workspace(question.workspace)
        added = self._vcs.added_by_branch(folder, workspace, question.branch, call.is_stopped)
        secrets = self._find(added.texts, call)[: question.limit]
        return SecretReport(head=added.head, secrets=secrets)

    def _find_in_texts(self, question: TextSearch, call: Call) -> FoundSecrets:
        self._require_search()
        texts = [ports.AddedText(text.where, text.text, text.path) for text in question.texts]
        return FoundSecrets(secrets=self._find(texts, call))
