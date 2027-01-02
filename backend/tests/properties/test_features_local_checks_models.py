import shlex

from hypothesis import given
from hypothesis import strategies as st

from nightdokk.features.local_checks.models import RED_EXIT_CODE, CheckSet, verdict

exit_codes = st.integers(min_value=0, max_value=255)
words = st.text(st.characters(codec="utf-8", exclude_characters="\0\n"), min_size=1)
commands = st.lists(st.lists(words, min_size=1, max_size=4).map(tuple), min_size=1, max_size=5)


@given(exit_codes)
def test_a_timeout_is_red_whatever_the_exit_code(exit_code: int) -> None:
    assert verdict(exit_code, timed_out=True) is False


@given(exit_codes)
def test_a_verdict_is_green_only_for_a_clean_exit(exit_code: int) -> None:
    expected = {0: True, RED_EXIT_CODE: False}.get(exit_code)
    assert verdict(exit_code, timed_out=False) is expected


def test_a_container_still_running_has_a_verdict_only_after_a_timeout() -> None:
    assert verdict(None, timed_out=True) is False
    assert verdict(None, timed_out=False) is None


@given(commands)
def test_every_command_gets_one_line_that_stops_the_set_when_it_fails(
    given_commands: list[tuple[str, ...]],
) -> None:
    first, *lines = CheckSet(tuple(given_commands)).script().split("\n")

    assert first == "exec 2>&1"
    assert len(lines) == len(given_commands)
    for line, command in zip(lines, given_commands, strict=True):
        assert line.endswith(f" && {shlex.join(command)} || exit {RED_EXIT_CODE}")
