from collections.abc import Callable
from dataclasses import dataclass, replace
from pathlib import Path
from typing import Protocol

import pytest

from nightdokk.core import ports, pull_requests
from nightdokk.core.pull_requests import BranchPush, IsStopped
from nightdokk.executor.git_messages import BranchHead
from repo_checks.executor_port_table import PACKAGE, TABLE
from repo_checks.executor_ports import Differs, NotSent, Sent, find_problems, port_names


def _with(planted: type) -> list[str]:
    changed = {
        planted if port is pull_requests.PushPort else port: methods
        for port, methods in TABLE.ports.items()
    }
    assert planted in changed
    return find_problems(replace(TABLE, ports=changed), port_names(PACKAGE))


@dataclass(frozen=True)
class _ForcedPush(BranchPush):
    force: bool


class _NewMethod(Protocol):
    def push(self, push: BranchPush, is_stopped: IsStopped) -> bool: ...
    def new_subjects(self, folder: Path, commit: str) -> list[str]: ...
    def has_work(self, folder: Path, commit: str, base: str) -> bool: ...
    def delete(self, folder: Path) -> None: ...


class _NoMethod(Protocol):
    def push(self, push: BranchPush, is_stopped: IsStopped) -> bool: ...
    def new_subjects(self, folder: Path, commit: str) -> list[str]: ...


class _NewParameter(Protocol):
    def push(self, push: BranchPush, is_stopped: IsStopped) -> bool: ...
    def new_subjects(self, folder: Path, commit: str, limit: int) -> list[str]: ...
    def has_work(self, folder: Path, commit: str, base: str) -> bool: ...


class _NoParameter(Protocol):
    def push(self, push: BranchPush, is_stopped: IsStopped) -> bool: ...
    def new_subjects(self, folder: Path, commit: str) -> list[str]: ...
    def has_work(self, folder: Path, commit: str) -> bool: ...


class _OtherType(Protocol):
    def push(self, push: BranchPush, is_stopped: IsStopped) -> bool: ...
    def new_subjects(self, folder: Path, commit: str) -> list[str]: ...
    def has_work(self, folder: Path, commit: str, base: int) -> bool: ...


class _LocalPath(Protocol):
    def push(self, push: BranchPush, is_stopped: IsStopped) -> bool: ...
    def new_subjects(self, folder: Path, commit: str) -> list[str]: ...
    def has_work(self, folder: Path, commit: str, base: Path) -> bool: ...


class _PerhapsNone(Protocol):
    def push(self, push: BranchPush, is_stopped: IsStopped) -> bool: ...
    def new_subjects(self, folder: Path, commit: str) -> list[str]: ...
    def has_work(self, folder: Path, commit: str | None, base: str) -> bool: ...


class _Callback(Protocol):
    def push(self, push: BranchPush, is_stopped: IsStopped) -> bool: ...
    def new_subjects(self, folder: Path, commit: str) -> list[str]: ...
    def has_work(self, folder: Path, commit: str, base: Callable[[], str]) -> bool: ...


class _OtherAnswer(Protocol):
    def push(self, push: BranchPush, is_stopped: IsStopped) -> bool: ...
    def new_subjects(self, folder: Path, commit: str) -> list[int]: ...
    def has_work(self, folder: Path, commit: str, base: str) -> bool: ...


class _NewField(Protocol):
    def push(self, push: _ForcedPush, is_stopped: IsStopped) -> bool: ...
    def new_subjects(self, folder: Path, commit: str) -> list[str]: ...
    def has_work(self, folder: Path, commit: str, base: str) -> bool: ...


@dataclass(frozen=True)
class _Fork:
    commit: str
    base: str


class _TwiceTheSame(Protocol):
    def push(self, push: BranchPush, is_stopped: IsStopped) -> bool: ...
    def new_subjects(self, folder: Path, commit: str) -> list[str]: ...
    def has_work(self, folder: Path, commit: str, base: str, fork: _Fork) -> bool: ...


class _Value(Protocol):
    account: str

    def push(self, push: BranchPush, is_stopped: IsStopped) -> bool: ...
    def new_subjects(self, folder: Path, commit: str) -> list[str]: ...
    def has_work(self, folder: Path, commit: str, base: str) -> bool: ...


class _OtherStop(Protocol):
    def push(self, push: BranchPush, is_stopped: int) -> bool: ...
    def new_subjects(self, folder: Path, commit: str) -> list[str]: ...
    def has_work(self, folder: Path, commit: str, base: str) -> bool: ...


@pytest.mark.parametrize(
    ("planted", "expected"),
    [
        (_NewMethod, ["delete: it has no message"]),
        (
            _NoMethod,
            ["has_work: no such method", "git.has_work: no method of a port uses this message"],
        ),
        (_NewParameter, ["new_subjects.limit: ProjectCommit has no field limit"]),
        (_NoParameter, ["has_work: nothing fills the field base"]),
        (_OtherType, ["has_work.base: the port has int, the message has str"]),
        (_LocalPath, ["has_work.base: the port has Path, the message has str"]),
        (_PerhapsNone, ["has_work.commit: only the port may be null"]),
        (
            _Callback,
            ["has_work.base: the port has collections.abc.Callable[[], str], the message has str"],
        ),
        (_OtherAnswer, ["new_subjects answer[]: the port has int, the message has str"]),
        (
            _TwiceTheSame,
            [
                "has_work.base: the field base has a value already",
                "has_work.commit: the field commit has a value already",
            ],
        ),
        (_Value, ["account: it has no message"]),
        (_OtherStop, ["push.is_stopped: the port has int now. It becomes a cancel"]),
        (_NewField, ["push.force: BranchPushOrder has no field force"]),
    ],
)
def test_a_change_of_a_port_without_its_message_is_noticed(
    planted: type, expected: list[str]
) -> None:
    planted.__name__ = "PushPort"
    shown = [problem.removeprefix("PushPort.") for problem in _with(planted)]
    assert shown == expected


def test_every_method_of_a_port_has_its_message() -> None:
    names = port_names(PACKAGE)
    assert {"PushPort", "SessionFilesPort", "ProviderPort"} <= names
    assert find_problems(TABLE, names) == []


def test_a_new_port_has_to_be_sorted(tmp_path: Path) -> None:
    (tmp_path / "ports.py").write_text(
        "class PodPort(Protocol): ...\n"
        "class PodRepositoryPort(typing.Protocol): ...\n"
        "class ItemPort(Protocol[T]): ...\n"
        "class Pod(Base): ...\n",
        encoding="utf-8",
    )
    assert port_names(tmp_path) == {"PodPort", "PodRepositoryPort", "ItemPort"}
    found = find_problems(TABLE, port_names(PACKAGE) | {"PodRepositoryPort"})
    assert found == ["PodRepositoryPort: send its methods, or say why not"]


def test_a_port_that_is_gone_leaves_the_table() -> None:
    found = find_problems(TABLE, port_names(PACKAGE) - {"HostProbe"})
    assert found == ["HostProbe: the table names it, but there is no such port"]


def test_a_message_that_no_port_needs_is_noticed() -> None:
    found = find_problems(replace(TABLE, without_a_port={}), port_names(PACKAGE))
    assert "container.start: no method of a port uses this message" in found


def test_a_value_that_is_not_sent_keeps_its_type() -> None:
    pair = (ports.BranchAdditions, BranchHead)
    other = Differs(left_out={"texts": NotSent(tuple[str, ...], "They travel as lines")})
    found = find_problems(
        replace(TABLE, structures={**TABLE.structures, pair: other}), port_names(PACKAGE)
    )
    assert found == [
        "VcsPort.added_by_branch answer.texts: the port has "
        "tuple[nightdokk.core.ports.AddedText, ...] now. They travel as lines"
    ]


def _with_method(port: type, name: str, sent: Sent) -> list[str]:
    changed = {**TABLE.ports, port: {**TABLE.ports[port], name: sent}}
    return find_problems(replace(TABLE, ports=changed), port_names(PACKAGE))


def test_the_lines_of_a_message_fit_the_port() -> None:
    sent = replace(TABLE.ports[ports.VcsPort]["added_by_branch"], lines="head")
    found = _with_method(ports.VcsPort, "added_by_branch", sent)
    assert found == ["VcsPort.added_by_branch lines: the port has None, the message has AddedText"]


def test_a_value_that_may_be_null_only_in_the_message_is_noticed() -> None:
    sent = TABLE.ports[ports.ExecutionNodePort]["read_ended_log"]
    strict = replace(sent, params=replace(sent.params, also_null={}))
    found = _with_method(ports.ExecutionNodePort, "read_ended_log", strict)
    assert found == ["ExecutionNodePort.read_ended_log.max_bytes: only the message may be null"]
