import io
import json
import os
import tempfile
from collections.abc import Callable
from pathlib import Path
from typing import Any
from uuid import UUID

import pytest

from executor_process import OtherFailureError, running_executor
from nightdokk.adapters.vcs import GitVcsAdapter
from nightdokk.core.models import DiskFullError, WorktreeInfo
from nightdokk.core.ports import BranchMovedError, NodeTimeoutError, NodeUnavailableError, VcsError
from nightdokk.core.pull_requests import RemoteError, RemoteProblem
from nightdokk.executor.channel import KNOWN, BadMessageError, Call, Channel, Handler, Spawn
from nightdokk.executor.errors import NoSuchArtifactError
from nightdokk.executor.folders import DataFolder, ProjectFolders
from nightdokk.executor.git_answers import GitAnswers
from nightdokk.executor.git_messages import ProjectFolder
from nightdokk.executor.messages import (
    ECHO,
    AttachmentPiece,
    Echo,
    FileNames,
    LineCount,
    Method,
    Nothing,
)

_NODE = UUID("3f2b8c1e-6a4d-4e0b-9a57-1c2d3e4f5a6b")
_MAX_LINE_BYTES = 8_388_608
_CHECK = Method("node.check", Nothing, Nothing)


def _at_once(job: Callable[[], None]) -> None:
    job()


def _request(number: int, method: str = "node.check", **params: object) -> bytes:
    return json.dumps({"id": number, "method": method, "params": params}).encode() + b"\n"


def _answers(
    requests: bytes, *handlers: Handler[Any, Any], spawn: Spawn = _at_once
) -> list[dict[str, object]]:
    with tempfile.TemporaryFile() as output:
        Channel(output.fileno(), handlers, spawn).serve(_NODE, io.BytesIO(requests))
        output.seek(0)
        hello, *answers = [json.loads(line) for line in output]
    assert hello == {"hello": {"protocol": 7, "node": str(_NODE)}}
    return answers


def _failing(error: Exception) -> Handler[Nothing, Nothing]:
    def fail(_params: Nothing, _call: Call) -> Nothing:
        raise error

    return Handler(_CHECK, fail)


@pytest.mark.parametrize(
    ("error", "kind", "message"),
    [
        (NodeTimeoutError(), "node_timeout", "Podman did not finish in time"),
        (NodeUnavailableError(), "node_unavailable", "Podman is not responding"),
        (NoSuchArtifactError("no answers.json"), "no_such_artifact", "no answers.json"),
        (FileNotFoundError("no podman"), "failed", "no podman"),
        (BranchMovedError("main moved"), "branch_moved", "main moved"),
        (VcsError("no branch"), "vcs", "no branch"),
        (DiskFullError("1 GB left"), "disk_full", "1 GB left"),
        (RuntimeError("exit code 125"), "failed", "exit code 125"),
        (ValueError(), "failed", "ValueError"),
        (BrokenPipeError("git ended"), "failed", "git ended"),
        (OSError("name \udcff"), "failed", "name ?"),
    ],
)
def test_an_error_keeps_its_kind(error: Exception, kind: str, message: str) -> None:
    expected = {"kind": kind, "message": message, "problem": None}
    assert _answers(_request(4), _failing(error)) == [{"id": 4, "error": expected}]


def test_a_long_error_keeps_its_start_and_its_reason() -> None:
    error = RuntimeError(f"podman failed {'prompt ' * 10_000}: no such image")
    [answer] = _answers(_request(4), _failing(error))
    text = json.dumps(answer)
    assert "podman failed prompt" in text
    assert ": no such image" in text
    assert len(text) < 20_000


def test_an_error_of_github_keeps_its_problem() -> None:
    error = RemoteError(RemoteProblem.SIGNED_OUT, "Sign in again")
    expected = {"kind": "remote", "message": "Sign in again", "problem": "signed_out"}
    assert _answers(_request(4), _failing(error)) == [{"id": 4, "error": expected}]


def test_ten_thousand_requests_are_taken_in_order() -> None:
    taken: list[str] = []

    def take(params: Echo, _call: Call) -> LineCount:
        taken.extend(params.lines)
        return LineCount(lines=params.repeat)

    requests = b"".join(
        _request(number, ECHO.name, lines=[str(number)], repeat=number) for number in range(10_000)
    )
    answers = _answers(requests, Handler(ECHO, take))
    assert taken == [str(number) for number in range(10_000)]
    assert answers == [{"id": number, "result": {"lines": number}} for number in range(10_000)]


def test_bytes_arrive_as_they_were_sent() -> None:
    taken: list[bytes] = []
    write = Method("files.write_attachment", AttachmentPiece, Nothing)

    def take(params: AttachmentPiece, _call: Call) -> Nothing:
        taken.append(params.content)
        return Nothing()

    piece = {"session": str(_NODE), "name": "a", "offset": 0, "content": "//79", "is_last": True}
    assert _answers(_request(1, write.name, **piece), Handler(write, take)) == [
        {"id": 1, "result": {}}
    ]
    assert taken == [b"\xff\xfe\xfd"]


def test_wrong_params_are_refused_without_repeating_them() -> None:
    secret = _request(1, "node.check", prompt="secret")
    [answer] = _answers(secret, _failing(AssertionError("must not run")))
    assert answer["id"] == 1
    assert "'kind': 'invalid_request'" in str(answer)
    assert "secret" not in str(answer)


def test_a_method_without_a_handler_is_refused() -> None:
    [answer] = _answers(_request(1, "node.check"))
    assert "'kind': 'not_supported'" in str(answer)


def test_the_executor_answers_every_method(tmp_path: Path) -> None:
    kinds: dict[str, str] = {}
    with running_executor(tmp_path) as executor:
        for method in KNOWN:
            with pytest.raises(OtherFailureError) as refused:
                executor.ask(method, unknown=1)
            kinds[method] = refused.value.kind
    assert kinds == dict.fromkeys(KNOWN, "invalid_request")


def test_an_unknown_method_is_refused() -> None:
    [answer] = _answers(_request(1, "node.explode"))
    assert "'kind': 'invalid_request'" in str(answer)


def test_an_answer_that_is_too_long_becomes_an_error() -> None:
    names = Method("git.manifest_names", Nothing, FileNames)

    def answer_all(_params: Nothing, _call: Call) -> FileNames:
        return FileNames(names=("x" * _MAX_LINE_BYTES,))

    [answer] = _answers(_request(1, names.name), Handler(names, answer_all))
    assert "'kind': 'failed'" in str(answer)
    assert "too long" in str(answer)


def test_a_request_of_the_longest_length_is_read_and_a_longer_one_ends_the_connection() -> None:
    longest = _request(1)[:-1].ljust(_MAX_LINE_BYTES) + b"\n"
    assert len(_answers(longest, _failing(VcsError("read")))) == 1
    with pytest.raises(BadMessageError, match="longer than 8388608 bytes"):
        _answers(b" " + longest)


@pytest.mark.parametrize("line", [b"{", b"[]", b'{"id": -1, "method": "a", "params": {}}', b"\xff"])
def test_a_message_that_cannot_be_read_ends_the_connection(line: bytes) -> None:
    with pytest.raises(BadMessageError, match="cannot be read"):
        _answers(line + b"\n")


def test_half_a_message_of_a_server_that_ended_is_ignored() -> None:
    assert _answers(_request(1)[:-1]) == []


def test_a_cancel_and_the_end_of_the_server_stop_only_their_requests() -> None:
    seen: list[tuple[bool, bool]] = []
    calls: list[Call] = []
    jobs: list[Callable[[], None]] = []

    def note(_params: Nothing, call: Call) -> Nothing:
        calls.append(call)
        if len(calls) == 2:
            seen.append((calls[0].is_stopped(), calls[1].is_stopped()))
        return Nothing()

    def after_cancel(job: Callable[[], None]) -> None:
        jobs.append(job)
        if len(jobs) == 3:
            jobs[0]()
            jobs[1]()

    requests = [_request(1), _request(2), b'{"cancel": 1}\n', b'{"cancel": 9}\n', _request(3)]
    _answers(b"".join(requests), Handler(_CHECK, note), spawn=after_cancel)
    assert seen == [(True, False)]


def test_work_learns_that_the_server_is_gone() -> None:
    stopped: list[bool] = []
    jobs: list[Callable[[], None]] = []

    def note(_params: Nothing, call: Call) -> Nothing:
        stopped.append(call.is_stopped())
        return Nothing()

    requests, server = os.pipe()
    answers, output = os.pipe()
    os.write(server, _request(1))
    os.close(server)
    with open(requests, "rb") as lines:
        Channel(output, (Handler(_CHECK, note),), jobs.append).serve(_NODE, lines)
    os.close(answers)
    [job] = jobs
    job()
    os.close(output)
    assert stopped == [True]


def test_a_worktree_whose_name_cannot_be_sent_does_not_hide_the_others(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    found = [
        WorktreeInfo(path=Path(path), branch="main", head_sha="0" * 40)
        for path in ("/owner/\udcff", "/owner/ї")
    ]

    def listed(_vcs: GitVcsAdapter, _repo: Path, _root: Path | None) -> list[WorktreeInfo]:
        return found

    monkeypatch.setattr(GitVcsAdapter, "list_worktrees", listed)
    projects = ProjectFolders(DataFolder(tmp_path))
    projects.remember(ProjectFolder(project=_NODE, folder="/owner", worktrees=None))
    handlers = GitAnswers(Path("git"), DataFolder(tmp_path), projects).handlers
    readable = {"path": "/owner/ї", "branch": "main", "head": "0" * 40}
    assert _answers(_request(1, "git.list_worktrees", project=str(_NODE)), *handlers) == [
        {"id": 1, "result": {"worktrees": [readable]}}
    ]
