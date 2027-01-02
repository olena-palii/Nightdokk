import os
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from functools import partial
from pathlib import Path
from subprocess import STDOUT, CalledProcessError
from threading import Thread
from time import monotonic

import pytest
from hypothesis import given
from hypothesis import strategies as st

from nightdokk.adapters.podman_commands import Errors, PodmanCommands, Talk, follow_within
from nightdokk.adapters.podman_live import LiveCommands, read_while_running
from nightdokk.adapters.podman_logs import PodmanLogs
from nightdokk.adapters.podman_running import RunningContainers
from nightdokk.core.ports import NodeTimeoutError

_LINES = st.lists(st.sampled_from(["", "a", "ab", "ї"]), max_size=6)


def _never() -> bool:
    return False


@given(
    lines=_LINES,
    last=st.sampled_from(["", "no end"]),
    live_lines=st.lists(st.integers(0, 6), min_size=3, max_size=3),
    breaks=st.lists(st.integers(0, 6), max_size=2),
)
def test_every_line_comes_once_wherever_a_live_reading_ends_or_breaks(
    lines: list[str], last: str, live_lines: list[int], breaks: list[int]
) -> None:
    log = "".join(f"{line}\n" for line in lines) + last

    def read_again(
        command: tuple[str, ...], _seconds: float | None, _errors: Errors = STDOUT
    ) -> Iterator[str]:
        return iter(log.splitlines(keepends=True) if command[1] == "logs" else ())

    def read_live(*_: object) -> Iterator[str]:
        return iter([f"{line}\n" for line in lines][: live_lines.pop()])

    logs = PodmanLogs("podman", PodmanCommands(follow=read_again), read_live)
    saved: list[str] = []
    for taken in breaks:
        reading = logs.stream("one", len(saved))
        saved.extend(line for _, line in zip(range(taken), reading, strict=False))
    saved.extend(logs.stream("one", len(saved)))

    assert "".join(saved) == log


def test_a_live_reading_hands_on_whole_lines_and_asks_only_once_a_second(tmp_path: Path) -> None:
    podman, asked = tmp_path / "podman", tmp_path / "asked"
    says = "printf '\\303'; sleep 0.1; printf '\\251\\r\\n'"
    podman.write_text(
        f"""#!/bin/sh
case $1 in
  wait) exec sleep 3 ;;
  ps) echo asked >> '{asked}'; echo one ;;
  logs) for i in 1 2 3 4 5; do {says}; done; printf half; exec sleep 600 ;;
esac
"""
    )
    podman.chmod(0o755)
    program = str(podman)
    commands = LiveCommands((program, "logs"), (program, "wait"), "one")

    assert list(read_while_running(commands, RunningContainers(program))) == ["é\n"] * 5
    assert 1 <= len(asked.read_text().splitlines()) <= 4


def test_many_readings_share_one_question_that_begins_after_each_batch(tmp_path: Path) -> None:
    podman, asked = tmp_path / "podman", tmp_path / "asked"
    podman.write_text(f"#!/bin/sh\necho asked >> '{asked}'\necho one\necho two\n")
    podman.chmod(0o755)
    running = RunningContainers(str(podman))
    names = ["one", "two", "three"] * 4

    with ThreadPoolExecutor(len(names)) as readers:
        for _ in range(2):
            answers = readers.map(partial(running.includes, has_ended=_never), names)
            assert list(answers) == [True, True, False] * 4

    assert asked.read_text().splitlines() == ["asked"] * 2


def test_an_answer_of_a_question_that_began_earlier_does_not_count(tmp_path: Path) -> None:
    podman, began, answer = (tmp_path / name for name in ("podman", "began", "answer"))
    os.mkfifo(began)
    os.mkfifo(answer)
    podman.write_text(
        f"#!/bin/sh\nmkdir '{tmp_path}/first' 2>/dev/null || exit 0\n"
        f"echo began > '{began}'\ncat '{answer}'\n"
    )
    podman.chmod(0o755)
    running = RunningContainers(str(podman))

    with ThreadPoolExecutor(1) as readers:
        early = readers.submit(running.includes, "one", _never)
        assert began.read_text() == "began\n"
        is_running_later = running.includes("one", _never)
        answer.write_text("one\n")
        assert early.result()
    assert not is_running_later


def test_a_question_that_fails_is_asked_again_until_the_patience_ends(tmp_path: Path) -> None:
    podman = tmp_path / "podman"
    podman.write_text(
        f"#!/bin/sh\necho one\nif mkdir '{tmp_path}/failed' 2>/dev/null; then exit 125; fi\n"
    )
    podman.chmod(0o755)
    assert RunningContainers(str(podman)).includes("one", _never)

    podman.write_text("#!/bin/sh\necho one\nexit 125\n")
    with pytest.raises(CalledProcessError):
        RunningContainers(str(podman), patience=0).includes("one", _never)


def test_readings_go_on_after_a_question_could_not_start(monkeypatch: pytest.MonkeyPatch) -> None:
    def refuse(_: Thread) -> None:
        raise RuntimeError("can't start new thread")

    running = RunningContainers("true")
    with monkeypatch.context() as patched, pytest.raises(RuntimeError):
        patched.setattr(Thread, "start", refuse)
        running.includes("one", _never)
    assert not running.includes("one", _never)


@pytest.mark.parametrize(
    "prints",
    [
        "echo 1; sleep 0.4; echo 1; sleep 0.4; echo 1; sleep 0.4; echo 1",
        "echo 1 >&2; sleep 0.4; echo 1 >&2; sleep 0.4; echo 1 >&2; sleep 0.4; echo 1 >&2",
        "printf 1; sleep 0.4; printf 1; sleep 0.4; printf 1; sleep 0.4; echo 1",
    ],
)
def test_a_log_is_not_given_up_while_podman_writes(prints: str, tmp_path: Path) -> None:
    podman = tmp_path / "podman"
    podman.write_text(f"#!/bin/sh\ncase $1 in container) echo apart ;; logs) {prints} ;; esac\n")
    podman.chmod(0o755)

    def follow_briefly(
        arguments: tuple[str, ...], _seconds: float | None, errors: Errors = STDOUT
    ) -> Iterator[str]:
        return follow_within(arguments, 0.8, errors)

    commands = PodmanCommands(follow=follow_briefly, read=follow_briefly)
    logs = PodmanLogs(str(podman), commands, lambda _: iter(()))
    for lines in (logs.stream("one"), logs.read_ended("one", 1000)):
        assert "".join(lines).replace("\n", "") == "1111"


def test_a_log_is_given_up_once_podman_writes_nothing_more(tmp_path: Path) -> None:
    command = ("/bin/sh", "-c", "echo 1 >&2; exec sleep 20")
    with (tmp_path / "errors").open("w+b") as errors, pytest.raises(NodeTimeoutError):
        list(follow_within(command, 0.3, errors))


_TALKS = "i=0; while [ $i -lt 80 ]; do echo x; sleep 0.1; i=$((i + 1)); done"


@pytest.mark.parametrize(
    "kept_open",
    ["sleep 8 >/dev/null", "sleep 8 2>/dev/null", f"({_TALKS}) >&2", f"({_TALKS})"],
    ids=["silent errors", "silent output", "errors", "output"],
)
def test_a_child_that_keeps_an_output_open_does_not_hold_up_the_limit(
    kept_open: str, tmp_path: Path
) -> None:
    command = ("/bin/sh", "-c", f"{kept_open} & echo done")
    begun = monotonic()
    with (tmp_path / "errors").open("w+b") as errors, pytest.raises(NodeTimeoutError):
        list(follow_within(command, 0.3, errors, Talk(is_renewed_by_output=False)))
    assert monotonic() - begun < 5


@pytest.mark.parametrize("amount", [1, 1_000_000])
def test_error_output_that_cannot_be_kept_is_an_error(amount: int, tmp_path: Path) -> None:
    command = ("/bin/sh", "-c", f"head -c {amount} /dev/zero >&2; echo done")
    (tmp_path / "errors").touch()
    with (tmp_path / "errors").open("rb") as errors, pytest.raises(OSError, match="write"):
        list(follow_within(command, 20, errors))


def test_a_question_that_fails_at_the_very_end_is_no_error(tmp_path: Path) -> None:
    looks = iter((False, False))
    running = RunningContainers(str(tmp_path / "missing"), patience=0)
    assert not running.includes("one", lambda: next(looks, True))
