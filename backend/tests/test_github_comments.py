import json

from fake_gh import Gh, GitHubOf
from nightdokk.adapters.host import Completed
from nightdokk.core.request_comments import NewAnswer, open_comments
from test_github_cli import REPOSITORY


def _said(identity: str, login: str, association: str, **how: object) -> dict[str, object]:
    return {
        "id": identity,
        "body": f"text {identity}",
        "url": f"https://example.test/{identity}",
        "createdAt": "2027-01-01T10:00:00Z",
        "publishedAt": "2027-01-01T10:20:00Z",
        "lastEditedAt": None,
        "isMinimized": False,
        "authorAssociation": association,
        "viewerDidAuthor": False,
        "author": {"__typename": "User", "login": login},
        **how,
    }


def _comments(*thread: dict[str, object], alone: tuple[dict[str, object], ...] = ()) -> Completed:
    first = {"id": "T1", "isResolved": False, "path": "a.py", "line": 3}
    request: dict[str, object] = {
        "comments": {"nodes": alone},
        "reviews": {"nodes": ()},
        "reviewThreads": {"nodes": [{**first, "comments": {"nodes": thread}}]},
    }
    body: dict[str, object] = {"data": {"repository": {"pullRequest": request}}}
    return Completed(0, json.dumps(body), "")


def _may(permission: str) -> Completed:
    return Completed(0, json.dumps({"permission": permission}), "")


def test_only_people_who_may_change_the_project_start_work(github_of: GitHubOf) -> None:
    gh = Gh(
        _comments(
            _said("owner", "owner", "OWNER", viewerDidAuthor=True),
            _said("writer", "writer", "COLLABORATOR"),
            _said("draft", "writer", "COLLABORATOR", state="PENDING"),
            alone=(
                _said("stranger", "stranger", "NONE"),
                _said("bot", "robot", "MEMBER", author={"__typename": "Bot", "login": "robot"}),
                _said("gone", "gone", "MEMBER", author=None),
                _said("hidden", "writer", "COLLABORATOR", isMinimized=True),
                _said("empty", "writer", "COLLABORATOR", body=" "),
            ),
        ),
        _may("write"),
    )

    found = open_comments(github_of(gh).comments(REPOSITORY, 7, lambda: False), ())

    assert [(one.id, one.thread, one.place) for one in found] == [("writer", "T1", "a.py:3")]
    assert found[0].text == "owner: text owner\n\nwriter: text writer"
    assert found[0].at.minute == 20
    assert len(gh.commands) == 2


def test_someone_who_may_only_read_the_project_starts_no_work(github_of: GitHubOf) -> None:
    gh = Gh(_comments(_said("reader", "reader", "COLLABORATOR")), _may("read"))

    assert open_comments(github_of(gh).comments(REPOSITORY, 7, lambda: False), ()) == ()


def test_an_answer_goes_into_its_thread_or_below_the_pull_request(github_of: GitHubOf) -> None:
    gh = Gh(*[Completed(0, "{}", "")] * 4)
    cli = github_of(gh)
    cli.answer(REPOSITORY, 7, NewAnswer("C1", "T1", "url", "done"), lambda: False)
    cli.answer(REPOSITORY, 7, NewAnswer("C2", None, "url", "done"), lambda: False)
    cli.set_resolved("T1", True, lambda: False)
    cli.set_resolved("T1", False, lambda: False)

    assert "thread=T1" in gh.commands[0]
    assert "repos/someone/project/issues/7/comments" in gh.commands[1]
    assert " resolveReviewThread" in " ".join(gh.commands[2])
    assert " unresolveReviewThread" in " ".join(gh.commands[3])
