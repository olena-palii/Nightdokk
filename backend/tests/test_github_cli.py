import json

import pytest

from nightdokk.adapters.github import GitHubCli
from nightdokk.adapters.host import Completed
from nightdokk.core.pull_request_checks import PullRequestState
from nightdokk.core.pull_requests import (
    GitHubRepository,
    IsStopped,
    NewPullRequest,
    PullRequest,
    RemoteError,
    RemoteProblem,
    github_repository,
)

REPOSITORY = GitHubRepository("someone", "project")
CHANGED = {"number": 12, "html_url": "https://example.test/12", "state": "open", "merged_at": None}


class Gh:
    def __init__(self, *answers: Completed) -> None:
        self.answers = list(answers)
        self.commands: list[tuple[str, ...]] = []

    def __call__(self, is_stopped: IsStopped, command: tuple[str, ...]) -> Completed:
        self.commands.append(command)
        return self.answers.pop(0)


def _node(number: int, state: str, *, copied: bool = False) -> dict[str, object]:
    url = f"https://example.test/{number}"
    return {"number": number, "url": url, "state": state, "isCrossRepository": copied}


def _found(
    *nodes: dict[str, object], permission: str = "WRITE", scopes: str | None = "gist, repo"
) -> Completed:
    repository = {"viewerPermission": permission, "pullRequests": {"nodes": list(nodes)}}
    header = "" if scopes is None else f"X-Oauth-Scopes: {scopes}\r\n"
    body = json.dumps({"data": {"repository": repository}})
    return Completed(0, f"HTTP/2.0 200 OK\r\n{header}\r\n{body}", "")


def _find(answer: Completed) -> PullRequest | None:
    return GitHubCli(Gh(answer)).find(REPOSITORY, "nightdokk/one", lambda: False)


def test_the_open_pull_request_of_the_branch_is_found_before_a_newer_closed_one() -> None:
    found = _find(_found(_node(9, "CLOSED"), _node(8, "OPEN")))

    assert found == PullRequest(8, "https://example.test/8", PullRequestState.OPEN)


def test_a_pull_request_from_a_copy_of_the_project_does_not_count() -> None:
    assert _find(_found(_node(9, "OPEN", copied=True))) is None
    found = _find(_found(_node(9, "OPEN", copied=True), _node(5, "MERGED")))
    assert found == PullRequest(5, "https://example.test/5", PullRequestState.MERGED)


@pytest.mark.parametrize("answer", [_found(permission="READ"), _found(scopes="gist, read:org")])
def test_a_sign_in_without_the_right_is_named(answer: Completed) -> None:
    with pytest.raises(RemoteError) as refused:
        _find(answer)

    assert refused.value.problem == RemoteProblem.NO_RIGHT


@pytest.mark.parametrize("scopes", ["public_repo", "", None])
def test_a_sign_in_that_lists_no_missing_scope_is_tried(scopes: str | None) -> None:
    assert _find(_found(scopes=scopes)) is None


@pytest.mark.parametrize(
    ("done", "problem"),
    [
        (Completed(127, "", "gh is not installed"), RemoteProblem.SIGNED_OUT),
        (Completed(4, "", "To get started, run: gh auth login"), RemoteProblem.SIGNED_OUT),
        (Completed(1, "", "gh: Bad credentials (HTTP 401)"), RemoteProblem.SIGNED_OUT),
        (Completed(1, "", "error connecting to api.github.com"), RemoteProblem.UNREACHABLE),
        (Completed(1, "", "gh: API rate limit exceeded (HTTP 403)"), RemoteProblem.UNREACHABLE),
        (Completed(1, "", "gh: Bad Gateway (HTTP 502)"), RemoteProblem.UNREACHABLE),
        (Completed(124, "", "no answer in 120 seconds"), RemoteProblem.UNREACHABLE),
        (Completed(1, "", "gh: Resource not accessible (HTTP 403)"), RemoteProblem.NO_RIGHT),
        (Completed(1, "", "gh: Validation Failed (HTTP 422)"), RemoteProblem.REFUSED),
        (Completed(0, "HTTP/2.0 200 OK\r\n\r\n<html>", ""), RemoteProblem.UNREACHABLE),
    ],
)
def test_each_failure_says_what_kind_it_is(done: Completed, problem: RemoteProblem) -> None:
    with pytest.raises(RemoteError) as failed:
        _find(done)

    assert failed.value.problem == problem


def test_opening_sends_the_branch_and_the_text_and_closing_names_the_number() -> None:
    closed = {**CHANGED, "state": "closed"}
    gh = Gh(Completed(0, json.dumps(CHANGED), ""), Completed(0, json.dumps(closed), ""))
    github = GitHubCli(gh)

    opened = github.open(
        REPOSITORY, NewPullRequest("nightdokk/one", "main", "fix: it", "Why"), lambda: False
    )
    ended = github.close(REPOSITORY, 12, lambda: False)

    assert opened == PullRequest(12, "https://example.test/12", PullRequestState.OPEN)
    assert ended.state == PullRequestState.CLOSED
    assert gh.commands[0][4:7] == ("--method", "POST", "repos/someone/project/pulls")
    assert {"title=fix: it", "body=Why", "head=nightdokk/one", "base=main"} <= set(gh.commands[0])
    assert gh.commands[1][4:] == (
        "--method",
        "PATCH",
        "repos/someone/project/pulls/12",
        "-f",
        "state=closed",
    )


@pytest.mark.parametrize(
    "remote",
    [
        "https://github.com/someone/project.git",
        "https://github.com/someone/project",
        "https://someone@github.com/someone/project.git",
        "git@github.com:someone/project.git",
        "ssh://git@github.com/someone/project.git",
    ],
)
def test_every_form_of_an_address_on_github_is_read(remote: str) -> None:
    assert github_repository(remote) == REPOSITORY


@pytest.mark.parametrize(
    "remote", [None, "/home/me/project", "https://example.test/someone/project.git"]
)
def test_an_address_elsewhere_is_not_on_github(remote: str | None) -> None:
    assert github_repository(remote) is None


def _runs(*conclusions: str | None) -> Completed:
    listed = [{"id": 5 + index, "conclusion": each} for index, each in enumerate(conclusions)]
    return Completed(0, json.dumps({"workflow_runs": listed}), "")


def test_only_the_runs_that_did_not_pass_start_again() -> None:
    done = Completed(0, "", "")
    gh = Gh(_runs("success", "failure", None, "startup_failure"), done, done)

    assert GitHubCli(gh).rerun(REPOSITORY, "a" * 40, lambda: False)

    assert [command[-1] for command in gh.commands] == [
        f"repos/someone/project/actions/runs?head_sha={'a' * 40}&per_page=100",
        "repos/someone/project/actions/runs/6/rerun-failed-jobs",
        "repos/someone/project/actions/runs/8/rerun",
    ]


@pytest.mark.parametrize("status", [403, 422])
def test_runs_that_cannot_start_again_are_told(status: int) -> None:
    refused = Completed(1, "", f"gh: This workflow run cannot be retried (HTTP {status})")

    assert not GitHubCli(Gh(_runs())).rerun(REPOSITORY, "a" * 40, lambda: False)
    assert not GitHubCli(Gh(_runs("failure"), refused)).rerun(REPOSITORY, "a" * 40, lambda: False)


def test_a_closed_pull_request_is_opened_again() -> None:
    gh = Gh(Completed(0, json.dumps(CHANGED), ""))

    opened = GitHubCli(gh).reopen(REPOSITORY, 12, lambda: False)

    assert opened.state == PullRequestState.OPEN
    assert gh.commands[0][-3:] == ("repos/someone/project/pulls/12", "-f", "state=open")


def test_a_merge_names_the_approved_commit_and_squashes_it() -> None:
    gh = Gh(Completed(0, json.dumps({"sha": "f" * 40, "merged": True}), ""))

    merged = GitHubCli(gh).merge(REPOSITORY, 7, ("a" * 40, "feat: one (#7)"), lambda: False)

    assert merged == "f" * 40
    assert "repos/someone/project/pulls/7/merge" in gh.commands[0]
    assert {"merge_method=squash", "sha=" + "a" * 40} <= set(gh.commands[0])


@pytest.mark.parametrize(
    ("said", "problem"),
    [
        (
            "gh: Base branch was modified. Try again. (HTTP 405)",
            RemoteProblem.UNREACHABLE,
        ),
        ("gh: Required status check is expected. (HTTP 405)", RemoteProblem.REFUSED),
        ("gh: Head branch was modified. (HTTP 409)", RemoteProblem.REFUSED),
    ],
)
def test_a_refused_merge_differs_from_one_to_try_again(said: str, problem: RemoteProblem) -> None:
    with pytest.raises(RemoteError) as failed:
        GitHubCli(Gh(Completed(1, "", said))).merge(
            REPOSITORY, 7, ("a" * 40, "feat: one (#7)"), lambda: False
        )

    assert failed.value.problem == problem
