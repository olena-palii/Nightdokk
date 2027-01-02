import io
import json
import os
import select
import tempfile
import tracemalloc
from collections.abc import Callable, Generator
from contextlib import contextmanager, suppress
from pathlib import Path
from threading import Thread
from time import monotonic
from typing import Any
from uuid import UUID

import pytest

from executor_process import running_executor
from nightdokk.adapters.podman import LocalPodmanNode
from nightdokk.executor.channel import KNOWN, BadMessageError, Call, Channel, Handler
from nightdokk.executor.log_answers import log_handlers
from nightdokk.executor.messages import LineCount, LogRequest

_NODE = UUID("3f2b8c1e-6a4d-4e0b-9a57-1c2d3e4f5a6b")
_FOLLOW = {"container": "one", "after": 0, "follow": True, "max_bytes": None}
_ENDED = {"container": "one", "after": 0, "follow": False, "max_bytes": 1000}


def _podman(folder: Path, script: str) -> Path:
    podman = folder / "podman"
    podman.write_text(f"#!/bin/sh\n{script}\n", encoding="utf-8")
    podman.chmod(0o755)
    return podman


class Conversation:
    def __init__(self, podman: Path) -> None:
        requests, self._server = os.pipe()
        self._answers, self._output = os.pipe()
        handlers = log_handlers(podman, LocalPodmanNode(podman, UUID(int=1)))
        self._jobs: list[Thread] = []
        self._has_left = False

        def spawn(job: Callable[[], None]) -> None:
            self._jobs.append(Thread(target=job, daemon=True))
            self._jobs[-1].start()

        def serve() -> None:
            with open(requests, "rb") as lines, suppress(BadMessageError):
                Channel(self._output, handlers, spawn).serve(_NODE, lines)

        self._serving = Thread(target=serve, daemon=True)
        self._serving.start()
        self._incoming = open(self._answers, "rb", buffering=0)  # noqa: SIM115
        assert "hello" in self.read()

    def send(self, **message: object) -> None:
        os.write(self._server, json.dumps(message).encode() + b"\n")

    def ask(self, **params: object) -> None:
        self.send(id=1, method="container.read_lines", params=params)

    def says_something_within(self, seconds: float) -> bool:
        return bool(select.select([self._incoming], [], [], seconds)[0])

    def read(self) -> dict[str, Any]:
        return json.loads(self._incoming.readline())

    def read_to_the_end(self) -> dict[str, Any]:
        while "line" in (message := self.read()):
            pass
        return message

    def leave(self) -> None:
        if not self._has_left:
            self._has_left = True
            os.close(self._server)
        self._serving.join(30)

    def work_ends_within(self, seconds: float) -> bool:
        for job in self._jobs:
            job.join(seconds)
        return not any(job.is_alive() for job in self._jobs)

    def close(self) -> None:
        self.leave()
        Thread(target=self._incoming.readall, daemon=True).start()
        assert self.work_ends_within(20)
        os.close(self._output)


@contextmanager
def _talking(podman: Path) -> Generator[Conversation]:
    conversation = Conversation(podman)
    try:
        yield conversation
    finally:
        conversation.close()


def test_the_process_reads_a_log_after_a_number_of_lines(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    _podman(tmp_path, 'echo "$@"; echo "ї" >&2; echo; printf last')
    monkeypatch.setenv("PATH", str(tmp_path), prepend=os.pathsep)
    with running_executor(tmp_path / "data") as executor:
        result, lines = executor.ask("container.read_lines", **_FOLLOW)
        assert lines == ["logs --follow -- one\n", "ї\n", "\n", "last"]
        assert result == {"lines": 4}
        assert executor.ask("container.read_lines", **{**_FOLLOW, "after": 2}) == (
            {"lines": 2},
            ["\n", "last"],
        )
        assert executor.ask("container.read_lines", **{**_ENDED, "after": 1, "max_bytes": 12}) == (
            {"lines": 1},
            ["\N{REPLACEMENT CHARACTER}"],
        )


@pytest.mark.parametrize("question", [_FOLLOW, _ENDED], ids=["followed", "ended"])
def test_without_podman_its_logs_do_not_answer(tmp_path: Path, question: dict[str, object]) -> None:
    with _talking(tmp_path / "podman") as talk:
        talk.ask(**question)
        assert talk.read()["error"]["kind"] == "node_unavailable"


@pytest.mark.parametrize("question", [_FOLLOW, _ENDED], ids=["followed", "ended"])
def test_a_cancel_ends_podman_also_when_it_ignores_the_request_to_end(
    tmp_path: Path, question: dict[str, object]
) -> None:
    wait = "i=0; while [ $i -lt 40 ]; do sleep 1; i=$((i + 1)); done"
    ready = tmp_path / "ready"
    os.mkfifo(ready)
    podman = _podman(tmp_path, f"trap '' TERM\necho ready > '{ready}'\n{wait}")
    with _talking(podman) as talk:
        talk.ask(**question)
        assert ready.read_text(encoding="utf-8") == "ready\n"
        begun = monotonic()
        talk.send(cancel=1)
        assert talk.read() == {"id": 1, "result": {"lines": 0}}
        assert monotonic() - begun < 20


def test_a_paused_log_sends_nothing_until_it_goes_on(tmp_path: Path) -> None:
    with _talking(_podman(tmp_path, "exec yes one")) as talk:
        talk.ask(**_FOLLOW)
        assert talk.read()["line"]["text"] == "one\n"
        talk.send(pause=1)
        talk.send(pause=7)
        index = 0
        while talk.says_something_within(1):
            index = talk.read()["line"]["index"]
        talk.send(resume=1)
        assert talk.read()["line"]["index"] == index + 1
        talk.send(cancel=1)
        assert talk.read_to_the_end()["result"]["lines"] > index


@pytest.mark.parametrize("way", ["cancel", "the server is gone"])
def test_a_paused_log_can_be_ended(tmp_path: Path, way: str) -> None:
    with _talking(_podman(tmp_path, "exec yes one")) as talk:
        talk.ask(**_FOLLOW)
        talk.read()
        talk.send(pause=1)
        while talk.says_something_within(1):
            talk.read()
        if way == "cancel":
            talk.send(cancel=1)
            talk.send(pause=1)
            assert "result" in talk.read_to_the_end()
        else:
            talk.leave()
        assert talk.work_ends_within(20)


def test_an_endless_line_of_an_ended_container_is_not_kept_in_memory(tmp_path: Path) -> None:
    podman = _podman(tmp_path, "head -c 30000000 /dev/zero | tr '\\0' x")
    with _talking(podman) as talk:
        tracemalloc.start()
        try:
            talk.ask(**_ENDED)
            assert talk.read()["line"]["text"] == "x" * 1001
            _, peak = tracemalloc.get_traced_memory()
        finally:
            tracemalloc.stop()
    assert peak < 4_000_000


def test_work_that_is_ended_before_its_program_starts_ends_the_program_and_never_pauses() -> None:
    ended: list[str] = []

    def read(_params: LogRequest, call: Call) -> LineCount:
        call.stop()
        call.pause()
        call.on_stop(lambda: ended.append("program"))
        call.send_line("last")
        return LineCount(lines=call.lines)

    with tempfile.TemporaryFile() as output:
        handler = Handler(KNOWN["container.read_lines"], read)
        request = {"id": 1, "method": "container.read_lines", "params": _FOLLOW}
        lines = io.BytesIO(json.dumps(request).encode() + b"\n")
        jobs: list[Thread] = []

        def spawn(job: Callable[[], None]) -> None:
            jobs.append(Thread(target=job, daemon=True))
            jobs[0].start()
            jobs[0].join(20)

        Channel(output.fileno(), (handler,), spawn).serve(_NODE, lines)
        assert not jobs[0].is_alive()
    assert ended[0] == "program"


def test_a_log_that_the_executor_ends_by_itself_never_looks_finished(tmp_path: Path) -> None:
    with _talking(_podman(tmp_path, "echo one; exec sleep 600")) as talk:
        talk.ask(**_FOLLOW)
        assert talk.read()["line"]["text"] == "one\n"
        talk.send(wrong="message")
        assert talk.work_ends_within(20)
        assert not talk.says_something_within(0)


def test_an_endless_line_of_a_running_container_comes_in_parts(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr("nightdokk.executor.log_answers._LONGEST_LINE", 1000)
    script = "head -c 2500 /dev/zero | tr '\\0' x; echo; echo next"
    with _talking(_podman(tmp_path, script)) as talk:
        talk.ask(**_FOLLOW)
        lines = [talk.read()["line"]["text"] for _ in range(4)]
        assert lines == ["x" * 1000, "x" * 1000, "x" * 500 + "\n", "next\n"]
        assert talk.read() == {"id": 1, "result": {"lines": 4}}


def test_a_cancel_in_the_middle_of_a_character_is_no_error(tmp_path: Path) -> None:
    ready = tmp_path / "ready"
    os.mkfifo(ready)
    podman = _podman(tmp_path, f"printf '\\303'\necho ready > '{ready}'\nexec sleep 600")
    with _talking(podman) as talk:
        talk.ask(**_FOLLOW)
        assert ready.read_text(encoding="utf-8") == "ready\n"
        talk.send(cancel=1)
        assert talk.read() == {"id": 1, "result": {"lines": 0}}
