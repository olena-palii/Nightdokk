from collections.abc import Iterable
from pathlib import Path
from typing import Any

from nightdokk.adapters.gitleaks import Gitleaks
from nightdokk.adapters.vcs import GitVcsAdapter
from nightdokk.core import ports, secret_search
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


def _shown(found: Iterable[secret_search.FoundSecret]) -> tuple[FoundSecret, ...]:
    return tuple(FoundSecret(rule=secret.rule, where=secret.where) for secret in found)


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

    def _ready_search(self) -> Gitleaks:
        if not self._search.is_ready():
            raise NotReadyError("The search for secrets is not installed")
        return self._search

    def _folder_of(self, project: ProjectPlace) -> Path:
        try:
            return self._projects.find(project)
        except NotReadyError as exc:
            raise ports.NodeUnavailableError from exc

    def _find_in_branch(self, question: SecretSearch, call: Call) -> SecretReport:
        folder, search = self._folder_of(question.project), self._ready_search()
        workspace = self._data.workspace(question.workspace)
        added = self._vcs.added_by_branch(folder, workspace, question.branch)
        found = search.find(added.texts, call.is_stopped)
        return SecretReport(head=added.head, secrets=_shown(found[: question.limit]))

    def _find_in_texts(self, question: TextSearch, call: Call) -> FoundSecrets:
        texts = [ports.AddedText(text.where, text.text, text.path) for text in question.texts]
        return FoundSecrets(secrets=_shown(self._ready_search().find(texts, call.is_stopped)))
