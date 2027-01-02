from collections.abc import Iterator
from pathlib import Path

from hypothesis import given
from hypothesis import strategies as st

from nightdokk.adapters.podman_commands import PodmanCommands
from nightdokk.adapters.podman_live import LiveCommands, read_while_running
from nightdokk.adapters.podman_logs import PodmanLogs

_LINES = st.lists(st.sampled_from(["", "a", "ab", "ї"]), max_size=6)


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

    def read_again(_command: tuple[str, ...], _seconds: float | None) -> Iterator[str]:
        return iter(log.splitlines(keepends=True))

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
  inspect) echo asked >> '{asked}'; echo true ;;
  logs) for i in 1 2 3 4 5; do {says}; done; printf half; exec sleep 600 ;;
esac
"""
    )
    podman.chmod(0o755)
    program = str(podman)
    commands = LiveCommands((program, "logs"), (program, "wait"), (program, "inspect"))

    assert list(read_while_running(commands)) == ["é\n"] * 5
    assert 1 <= len(asked.read_text().splitlines()) <= 4
