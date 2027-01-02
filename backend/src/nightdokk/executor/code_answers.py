from pathlib import Path
from typing import Any

from nightdokk.adapters.code_repository import GitCodeRepository
from nightdokk.executor.channel import Call, Handler
from nightdokk.executor.code_messages import (
    CodeCommit,
    CodeFolder,
    CodeRemote,
    CodeVersion,
    FilesAnswer,
    FilesQuestion,
    MainAnswer,
    MainQuestion,
    TitledCommit,
)
from nightdokk.executor.handlers import answering, sending


class CodeAnswers:
    def __init__(self, git_binary: Path) -> None:
        self._git_binary = git_binary

    @property
    def handlers(self) -> tuple[Handler[Any, Any], ...]:
        return (
            answering("code.commit", CodeFolder, CodeCommit, self._commit),
            answering("code.read_version", CodeFolder, CodeVersion, self._read_version),
            answering("code.has_remote", CodeFolder, CodeRemote, self._has_remote),
            sending("code.fetch_main", CodeFolder, CodeCommit, self._fetch_main),
            answering("code.compare_with_main", MainQuestion, MainAnswer, self._compare),
            answering("code.has_files", FilesQuestion, FilesAnswer, self._has_files),
        )

    def _code(self, asked: CodeFolder) -> GitCodeRepository:
        return GitCodeRepository(self._git_binary, Path(asked.folder))

    def _commit(self, asked: CodeFolder) -> CodeCommit:
        return CodeCommit(commit=self._code(asked).commit())

    def _read_version(self, asked: CodeFolder) -> CodeVersion:
        running = self._code(asked).running_code()
        return CodeVersion(commit=running.commit, changed=running.changed)

    def _has_remote(self, asked: CodeFolder) -> CodeRemote:
        return CodeRemote(found=self._code(asked).has_remote())

    def _fetch_main(self, asked: CodeFolder, call: Call) -> CodeCommit:
        return CodeCommit(commit=self._code(asked).fetch_main(call.is_stopped))

    def _compare(self, asked: MainQuestion) -> MainAnswer:
        found = self._code(asked).compare_with_main(asked.commit, asked.latest, asked.limit)
        return MainAnswer(
            ahead=found.ahead,
            behind=found.behind,
            missing=tuple(TitledCommit(commit=c.commit, title=c.title) for c in found.missing),
            changed_files=found.changed_files,
        )

    def _has_files(self, asked: FilesQuestion) -> FilesAnswer:
        files = {file.path: file.git_id for file in asked.files}
        return FilesAnswer(same=self._code(asked).has_files(asked.commit, files))
