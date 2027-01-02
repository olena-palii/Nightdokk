import re
from collections.abc import Callable
from typing import Annotated, Literal
from urllib.parse import quote

from pydantic import BaseModel, Field, TypeAdapter, ValidationError

from nightdokk.adapters.github_checks import READ, RULES, ChecksAnswer, reading, required_checks
from nightdokk.adapters.github_comments import (
    COMMENTS,
    REOPEN,
    REPLY,
    RESOLVE,
    CommentsAnswer,
    PermissionAnswer,
    conversations,
)
from nightdokk.adapters.host import Completed
from nightdokk.adapters.remote_errors import remote_error, signed_out
from nightdokk.core.pull_request_checks import PullRequestReading, PullRequestState
from nightdokk.core.pull_requests import (
    GitHubRepository,
    IsStopped,
    NewPullRequest,
    PullRequest,
    RemoteError,
    RemoteProblem,
)
from nightdokk.core.request_comments import Conversation, NewAnswer, answer_text

type RunUntil = Callable[[IsStopped, tuple[str, ...]], Completed]

_FIND = """
query($owner: String!, $name: String!, $branch: String!) {
  repository(owner: $owner, name: $name) {
    viewerPermission
    pullRequests(
      headRefName: $branch, first: 50, orderBy: {field: CREATED_AT, direction: DESC}
    ) {
      nodes { number url state isCrossRepository }
    }
  }
}
"""
_MAY_WRITE = {"ADMIN", "MAINTAIN", "WRITE"}
_REPOSITORY_SCOPES = {"repo", "public_repo"}
_SCOPES_HEADER = re.compile(r"^x-oauth-scopes:(.*)$", re.IGNORECASE | re.MULTILINE)
_RULES = (
    (
        re.compile(r"HTTP 401|Bad credentials|gh auth login", re.IGNORECASE),
        RemoteProblem.SIGNED_OUT,
    ),
    (
        re.compile(
            r"Base branch was modified|error connecting"
            r"|no answer in|dial tcp|timeout|timed out|connection re|no such host"
            r"|HTTP 5\d\d|HTTP 429|rate limit|Nightdokk is stopping|unexpected EOF|TLS handshake",
            re.IGNORECASE,
        ),
        RemoteProblem.UNREACHABLE,
    ),
    (
        re.compile(
            r"HTTP 403|HTTP 404|not accessible by|Could not resolve to a Repository",
            re.IGNORECASE,
        ),
        RemoteProblem.NO_RIGHT,
    ),
)
_NOT_INSTALLED = 127
_PAGE = 100
_NEEDS_SIGN_IN = 4


class _Found(BaseModel):
    number: int
    url: str
    state: Literal["OPEN", "CLOSED", "MERGED"]
    is_cross_repository: Annotated[bool, Field(alias="isCrossRepository")]


class _Nodes(BaseModel):
    nodes: list[_Found]


class _Repository(BaseModel):
    permission: Annotated[str | None, Field(alias="viewerPermission")]
    pull_requests: Annotated[_Nodes, Field(alias="pullRequests")]


class _Data(BaseModel):
    repository: _Repository


class _Answer(BaseModel):
    data: _Data


class _Changed(BaseModel):
    number: int
    html_url: str
    state: Literal["open", "closed"]
    merged_at: str | None = None


class _MergedAs(BaseModel):
    sha: str


class _ActionRun(BaseModel):
    id: int
    conclusion: str | None


class _ActionRuns(BaseModel):
    runs: Annotated[list[_ActionRun], Field(alias="workflow_runs")]


_RERUN = {"failure", "cancelled", "timed_out", "startup_failure"}
_RUNS = TypeAdapter(_ActionRuns)
_JOB = re.compile(r"/job/(\d+)")
_ANSWER = TypeAdapter(_Answer)
_CHANGED = TypeAdapter(_Changed)
_CHECKS = TypeAdapter(ChecksAnswer)
_COMMENTS = TypeAdapter(CommentsAnswer)
_MERGED = TypeAdapter(_MergedAs)
_PERMISSION = TypeAdapter(PermissionAnswer)

_NOT_IN_THE_PLAN = "or make this repository public to enable this feature"


def _problem(done: Completed) -> RemoteError:
    said = done.stderr.strip() or f"gh ended with exit code {done.exit_code}"
    if done.exit_code == _NOT_INSTALLED:
        return RemoteError(RemoteProblem.SIGNED_OUT, "The GitHub CLI (gh) is not installed")
    if done.exit_code == _NEEDS_SIGN_IN:
        return signed_out()
    return remote_error(said, _RULES, RemoteProblem.REFUSED)


def _require_rights(headers: str, permission: str | None) -> None:
    if permission not in _MAY_WRITE:
        message = "The GitHub account may not write to this repository"
        raise RemoteError(RemoteProblem.NO_RIGHT, message)
    listed = _SCOPES_HEADER.search(headers)
    scopes = {scope.strip() for scope in listed.group(1).split(",")} if listed else set[str]()
    if scopes - {""} and not scopes & _REPOSITORY_SCOPES:
        message = "The GitHub sign-in lacks the scope repo. Run gh auth refresh -s repo"
        raise RemoteError(RemoteProblem.NO_RIGHT, message)


def _read[T](model: TypeAdapter[T], text: str) -> T:
    try:
        return model.validate_json(text)
    except ValidationError as exc:
        message = "GitHub gave an answer that cannot be read"
        raise RemoteError(RemoteProblem.UNREACHABLE, message) from exc


def _pull_request(changed: _Changed) -> PullRequest:
    unmerged = PullRequestState.OPEN if changed.state == "open" else PullRequestState.CLOSED
    state = PullRequestState.MERGED if changed.merged_at else unmerged
    return PullRequest(changed.number, changed.html_url, state)


class GitHubCli:
    def __init__(self, run: RunUntil) -> None:
        self._run = run

    def _api(self, is_stopped: IsStopped, *arguments: str) -> str:
        command = ("gh", "api", "--hostname", "github.com", *arguments)
        done = self._run(is_stopped, command)
        if done.exit_code != 0:
            raise _problem(done)
        return done.stdout

    def find(
        self, repository: GitHubRepository, branch: str, is_stopped: IsStopped
    ) -> PullRequest | None:
        fields = {"owner": repository.owner, "name": repository.name, "branch": branch}
        given = [part for name, value in fields.items() for part in ("-f", f"{name}={value}")]
        said = self._api(is_stopped, "graphql", "--include", "-f", f"query={_FIND}", *given)
        headers, _, body = said.replace("\r\n", "\n").partition("\n\n")
        found = _read(_ANSWER, body).data.repository
        _require_rights(headers, found.permission)
        own = [node for node in found.pull_requests.nodes if not node.is_cross_repository]
        if not own:
            return None
        chosen = next((node for node in own if node.state == "OPEN"), own[0])
        return PullRequest(chosen.number, chosen.url, PullRequestState(chosen.state.lower()))

    def open(
        self, repository: GitHubRepository, new: NewPullRequest, is_stopped: IsStopped
    ) -> PullRequest:
        path = f"repos/{repository.owner}/{repository.name}/pulls"
        fields = {"title": new.title, "body": new.body, "head": new.branch, "base": new.base}
        given = [part for name, value in fields.items() for part in ("-f", f"{name}={value}")]
        said = self._api(is_stopped, "--method", "POST", path, *given)
        return _pull_request(_read(_CHANGED, said))

    def close(
        self, repository: GitHubRepository, number: int, is_stopped: IsStopped
    ) -> PullRequest:
        return self._set_state(repository, number, "closed", is_stopped)

    def reopen(
        self, repository: GitHubRepository, number: int, is_stopped: IsStopped
    ) -> PullRequest:
        return self._set_state(repository, number, "open", is_stopped)

    def _set_state(
        self, repository: GitHubRepository, number: int, state: str, is_stopped: IsStopped
    ) -> PullRequest:
        path = f"repos/{repository.owner}/{repository.name}/pulls/{number}"
        said = self._api(is_stopped, "--method", "PATCH", path, "-f", f"state={state}")
        return _pull_request(_read(_CHANGED, said))

    def merge(
        self,
        repository: GitHubRepository,
        number: int,
        commit_and_title: tuple[str, str],
        is_stopped: IsStopped,
    ) -> str:
        commit, title = commit_and_title
        path = f"repos/{repository.owner}/{repository.name}/pulls/{number}/merge"
        fields = {"merge_method": "squash", "sha": commit, "commit_title": title}
        given = [part for name, value in fields.items() for part in ("-f", f"{name}={value}")]
        said = self._api(is_stopped, "--method", "PUT", path, *given)
        return _read(_MERGED, said).sha

    def rerun(self, repository: GitHubRepository, commit: str, is_stopped: IsStopped) -> bool:
        path = f"repos/{repository.owner}/{repository.name}/actions/runs"
        said = self._api(is_stopped, f"{path}?head_sha={commit}&per_page=100")
        ended = [run for run in _read(_RUNS, said).runs if run.conclusion in _RERUN]
        for run in ended:
            how = "rerun" if run.conclusion == "startup_failure" else "rerun-failed-jobs"
            try:
                self._api(is_stopped, "--method", "POST", f"{path}/{run.id}/{how}")
            except RemoteError as exc:
                if exc.problem not in (RemoteProblem.REFUSED, RemoteProblem.NO_RIGHT):
                    raise
                return False
        return bool(ended)

    def log(self, repository: GitHubRepository, url: str, is_stopped: IsStopped) -> str:
        job = _JOB.search(url)
        if job is None:
            return ""
        path = f"repos/{repository.owner}/{repository.name}/actions/jobs/{job[1]}/logs"
        try:
            return self._api(is_stopped, path)
        except RemoteError as exc:
            if exc.problem in (RemoteProblem.UNREACHABLE, RemoteProblem.SIGNED_OUT):
                raise
            return ""

    def read(
        self, repository: GitHubRepository, number: int, is_stopped: IsStopped
    ) -> PullRequestReading:
        names = ("-f", f"owner={repository.owner}", "-f", f"name={repository.name}")
        given = (*names, "-F", f"number={number}", "-f", f"query={READ}")
        answer = _read(_CHECKS, self._api(is_stopped, "graphql", *given))
        if answer.pull_request.state != PullRequestState.OPEN:
            return reading(answer, frozenset())
        base = quote(answer.pull_request.base, safe="")
        path = f"repos/{repository.owner}/{repository.name}/rules/branches/{base}"
        rules = _read(RULES, self._rules(is_stopped, f"{path}?per_page={_PAGE}"))
        found = reading(answer, required_checks(rules))
        return found.validated_copy(all_listed=found.all_listed and len(rules) < _PAGE)

    def _rules(self, is_stopped: IsStopped, path: str) -> str:
        try:
            return self._api(is_stopped, path)
        except RemoteError as exc:
            if _NOT_IN_THE_PLAN in str(exc):
                return "[]"
            raise

    def comments(
        self, repository: GitHubRepository, number: int, is_stopped: IsStopped
    ) -> tuple[Conversation, ...]:
        names = ("-f", f"owner={repository.owner}", "-f", f"name={repository.name}")
        given = (*names, "-F", f"number={number}", "-f", f"query={COMMENTS}")
        answer = _read(_COMMENTS, self._api(is_stopped, "graphql", *given))

        def may_write(login: str) -> bool:
            people = f"repos/{repository.owner}/{repository.name}/collaborators"
            said = self._api(is_stopped, f"{people}/{quote(login, safe='')}/permission")
            return _read(_PERMISSION, said).permission in ("admin", "write")

        return conversations(answer, may_write)

    def answer(
        self, repository: GitHubRepository, number: int, new: NewAnswer, is_stopped: IsStopped
    ) -> None:
        body = ("-f", f"body={answer_text(new)}")
        if new.thread is None:
            path = f"repos/{repository.owner}/{repository.name}/issues/{number}/comments"
            self._api(is_stopped, "--method", "POST", path, *body)
        else:
            given = ("-f", f"query={REPLY}", "-f", f"thread={new.thread}", *body)
            self._api(is_stopped, "graphql", *given)

    def set_resolved(self, thread: str, resolved: bool, is_stopped: IsStopped) -> None:
        query = RESOLVE if resolved else REOPEN
        self._api(is_stopped, "graphql", "-f", f"query={query}", "-f", f"thread={thread}")
