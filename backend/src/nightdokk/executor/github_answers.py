from datetime import UTC, datetime
from typing import Any

from nightdokk.adapters.github import GitHubCli
from nightdokk.core import request_comments
from nightdokk.core.pull_request_checks import PullRequestReading
from nightdokk.core.pull_requests import (
    GitHubRepository,
    NewPullRequest,
    PullRequest,
    RemoteError,
    RemoteProblem,
)
from nightdokk.executor.channel import Call, Handler
from nightdokk.executor.check_logs import needed_part
from nightdokk.executor.github_messages import (
    AnswerOrder,
    CheckInfo,
    CheckLogRequest,
    Conversation,
    MergeAnswer,
    MergeOrder,
    PullRequestChecks,
    PullRequestFound,
    PullRequestInfo,
    PullRequestNumber,
    PullRequestOrder,
    PullRequestSearch,
    Repository,
    RerunAnswer,
    RerunOrder,
    Said,
    ThreadOrder,
)
from nightdokk.executor.handlers import sending
from nightdokk.executor.messages import LineCount, Nothing


def _of(repository: Repository) -> GitHubRepository:
    return GitHubRepository(repository.owner, repository.name)


def _shown(found: PullRequest) -> PullRequestInfo:
    return PullRequestInfo(number=found.number, url=found.url, state=found.state.value)


def _checks(found: PullRequestReading) -> PullRequestChecks:
    return PullRequestChecks(
        state=found.state.value,
        head=found.head,
        has_conflict=found.has_conflict,
        checks=tuple(
            CheckInfo(
                name=check.name,
                outcome=check.outcome.value,
                url=check.url,
                may_be_required=check.may_be_required,
            )
            for check in found.checks
        ),
        all_listed=found.all_listed,
        required=tuple(sorted(found.required)),
        title=found.title,
        merged_as=found.merged_as,
    )


def _moment(at: datetime) -> str:
    return at.astimezone(UTC).isoformat().replace("+00:00", "Z")


def _conversation(found: request_comments.Conversation) -> Conversation:
    return Conversation(
        url=found.url,
        said=tuple(
            Said(
                id=said.id,
                author=said.author,
                body=said.body,
                at=_moment(said.at),
                may_change=said.may_change,
                by_this_account=said.by_this_account,
                is_draft=said.is_draft,
            )
            for said in found.said
        ),
        thread=found.thread,
        resolved=found.resolved,
        place=found.place,
    )


def _send(line: str, call: Call) -> None:
    if call.is_stopped():
        raise RemoteError(RemoteProblem.UNREACHABLE, "Nightdokk is stopping")
    call.send_line(line)


class GitHubAnswers:
    def __init__(self, github: GitHubCli) -> None:
        self._github = github

    @property
    def handlers(self) -> tuple[Handler[Any, Any], ...]:
        return (
            sending("github.read_pull_request", PullRequestNumber, PullRequestChecks, self._read),
            sending("github.find_pull_request", PullRequestSearch, PullRequestFound, self._find),
            sending("github.open_pull_request", PullRequestOrder, PullRequestInfo, self._open),
            sending("github.close_pull_request", PullRequestNumber, PullRequestInfo, self._close),
            sending("github.reopen_pull_request", PullRequestNumber, PullRequestInfo, self._reopen),
            sending("github.merge_pull_request", MergeOrder, MergeAnswer, self._merge),
            sending("github.rerun_checks", RerunOrder, RerunAnswer, self._rerun),
            sending("github.read_check_log", CheckLogRequest, LineCount, self._read_log),
            sending("github.read_comments", PullRequestNumber, LineCount, self._read_comments),
            sending("github.answer_comment", AnswerOrder, Nothing, self._answer),
            sending("github.set_resolved", ThreadOrder, Nothing, self._set_resolved),
        )

    def _read(self, asked: PullRequestNumber, call: Call) -> PullRequestChecks:
        return _checks(self._github.read(_of(asked.repository), asked.number, call.is_stopped))

    def _find(self, asked: PullRequestSearch, call: Call) -> PullRequestFound:
        found = self._github.find(_of(asked.repository), asked.branch, call.is_stopped)
        return PullRequestFound(pull_request=None if found is None else _shown(found))

    def _open(self, order: PullRequestOrder, call: Call) -> PullRequestInfo:
        new = NewPullRequest(order.branch, order.base, order.title, order.body)
        return _shown(self._github.open(_of(order.repository), new, call.is_stopped))

    def _close(self, order: PullRequestNumber, call: Call) -> PullRequestInfo:
        return _shown(self._github.close(_of(order.repository), order.number, call.is_stopped))

    def _reopen(self, order: PullRequestNumber, call: Call) -> PullRequestInfo:
        return _shown(self._github.reopen(_of(order.repository), order.number, call.is_stopped))

    def _merge(self, order: MergeOrder, call: Call) -> MergeAnswer:
        approved = order.commit, order.title
        repository = _of(order.repository)
        return MergeAnswer(
            commit=self._github.merge(repository, order.number, approved, call.is_stopped)
        )

    def _rerun(self, order: RerunOrder, call: Call) -> RerunAnswer:
        repository = _of(order.repository)
        return RerunAnswer(started=self._github.rerun(repository, order.commit, call.is_stopped))

    def _read_log(self, asked: CheckLogRequest, call: Call) -> LineCount:
        log = self._github.log(_of(asked.repository), asked.url, call.is_stopped)
        for line in needed_part(log).split("\n"):
            _send(line, call)
        return LineCount(lines=call.lines)

    def _read_comments(self, asked: PullRequestNumber, call: Call) -> LineCount:
        repository = _of(asked.repository)
        for found in self._github.comments(repository, asked.number, call.is_stopped):
            _send(_conversation(found).model_dump_json(), call)
        return LineCount(lines=call.lines)

    def _answer(self, order: AnswerOrder, call: Call) -> Nothing:
        new = request_comments.NewAnswer(order.comment, order.thread, order.url, order.text)
        self._github.answer(_of(order.repository), order.number, new, call.is_stopped)
        return Nothing()

    def _set_resolved(self, order: ThreadOrder, call: Call) -> Nothing:
        self._github.set_resolved(order.thread, order.resolved, call.is_stopped)
        return Nothing()
