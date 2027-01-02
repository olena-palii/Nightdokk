from pathlib import Path
from typing import Any

from nightdokk.adapters.project_copies import GitProjectCopies
from nightdokk.adapters.push import GitPush
from nightdokk.core.ports import VcsError
from nightdokk.core.pull_requests import BaseCopy, BranchPush, ProjectCopy
from nightdokk.core.session_files import check_attachment_name
from nightdokk.executor.channel import Call, Handler
from nightdokk.executor.folders import DataFolder, ProjectFolders
from nightdokk.executor.git_messages import (
    BaseAnswer,
    BaseOrder,
    BranchPushOrder,
    CopyOrder,
    ProjectCommit,
    PushAnswer,
    Subjects,
    WorkAnswer,
    WorkQuestion,
)
from nightdokk.executor.handlers import answering, sending
from nightdokk.executor.messages import Nothing


class RemoteGitAnswers:
    def __init__(self, git_binary: Path, data: DataFolder, projects: ProjectFolders) -> None:
        self._git = GitPush(git_binary)
        self._copies = GitProjectCopies(git_binary)
        self._data = data
        self._projects = projects

    @property
    def handlers(self) -> tuple[Handler[Any, Any], ...]:
        return (
            sending("git.push", BranchPushOrder, PushAnswer, self._push),
            sending("git.new_subjects", ProjectCommit, Subjects, self._new_subjects),
            sending("git.has_work", WorkQuestion, WorkAnswer, self._has_work),
            sending("git.refresh_copy", CopyOrder, Nothing, self._refresh_copy),
            answering("git.write_newest_base", BaseOrder, BaseAnswer, self._write_newest_base),
        )

    def _push(self, order: BranchPushOrder, call: Call) -> PushAnswer:
        folder = self._projects.find(order.project)
        push = BranchPush(folder, order.url, order.branch, order.commit)
        return PushAnswer(pushed=self._git.push(push, call.is_stopped))

    def _new_subjects(self, question: ProjectCommit, call: Call) -> Subjects:
        folder = self._projects.find(question.project)
        found = self._git.new_subjects(folder, question.commit, call.is_stopped)
        return Subjects(subjects=tuple(found))

    def _has_work(self, question: WorkQuestion, call: Call) -> WorkAnswer:
        folder = self._projects.find(question.project)
        found = self._git.has_work(folder, question.commit, question.base, call.is_stopped)
        return WorkAnswer(has_work=found)

    def _refresh_copy(self, order: CopyOrder, call: Call) -> Nothing:
        copy = ProjectCopy(self._data.project_copy(order.project), order.url, order.base)
        try:
            self._copies.refresh(copy, call.is_stopped)
        except OSError as exc:
            raise VcsError(str(exc)) from exc
        return Nothing()

    def _write_newest_base(self, order: BaseOrder) -> BaseAnswer:
        check_attachment_name(order.name)
        copy = BaseCopy(self._data.project_copy(order.project), order.base, order.known)
        target = self._data.artifacts / str(order.session) / order.name
        return BaseAnswer(made=self._copies.newest_base(copy, target))
