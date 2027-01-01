import re
from collections.abc import Callable
from typing import Annotated, Literal

from pydantic import BaseModel, Field, ValidationError

from nightdokk.adapters.host import Completed
from nightdokk.adapters.remote_errors import remote_error, signed_out
from nightdokk.core.pull_requests import (
    GitHubRepository,
    IsStopped,
    NewPullRequest,
    PullRequest,
    PullRequestState,
    RemoteError,
    RemoteProblem,
)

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
            r"error connecting|no answer in|dial tcp|timeout|timed out|connection re|no such host"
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


def _read[T: BaseModel](model: type[T], text: str) -> T:
    try:
        return model.model_validate_json(text)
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
        found = _read(_Answer, body).data.repository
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
        return _pull_request(_read(_Changed, said))

    def close(
        self, repository: GitHubRepository, number: int, is_stopped: IsStopped
    ) -> PullRequest:
        path = f"repos/{repository.owner}/{repository.name}/pulls/{number}"
        said = self._api(is_stopped, "--method", "PATCH", path, "-f", "state=closed")
        return _pull_request(_read(_Changed, said))
