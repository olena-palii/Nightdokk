from unittest.mock import patch

from hypothesis import example, given
from hypothesis import strategies as st

from nightdokk.core import pull_request_checks
from nightdokk.core.pull_request_checks import CheckOutcome, CheckResult, failed_log
from nightdokk.executor.check_logs import needed_part

SHOWN = 100
LIMIT = 120 * SHOWN
CHECK = CheckResult(name="ci", outcome=CheckOutcome.FAILED, url=None)
LINES = st.tuples(
    st.sampled_from(["", "2027-01-01T10:00:00.1234567Z ", "\ufeff2027-01-01T10:00:00.1Z "]),
    st.sampled_from(["", "\x1b[31m", "\x1b[36;1m"]),
    st.sampled_from(["", "##[error]", "say ##[error]", "##[group]", "ї🎉 "]),
    st.text(max_size=20),
    st.sampled_from(["\n", "\n", "\r\n", "\r", "\u2028"]),
).map("".join)
BLOCKS = st.tuples(st.lists(LINES, max_size=4).map("".join), st.integers(1, 800))


def _shown(log: str) -> str:
    with patch.object(pull_request_checks, "LOG_CHARS", SHOWN):
        return failed_log([(CHECK, log)])


@given(st.lists(BLOCKS, max_size=4), st.integers(0, 60))
@example([("##[error]broke\n", 1), ("2027-01-01T10:00:00.1Z clean up\n", 800)], 0)
@example([("say ##[error] \n", 2_000)], 0)
@example([("long ", 4_000), ("\n", 1)], 0)
@example([("2027-01-01T10:00:00.1Z \x1b[31m##[error]" + "long " * 4_000 + "\n", 2)], 0)
@example([("\r", 1), ("2027-01-01T10:00:00.1234567Z \x1b[36;1m##[error]0000\r", 240)], 0)
@example([("say ", 1), ("##[error]00 ", 999), ("\nclean up 12", 1)], 0)
def test_the_part_that_is_sent_shows_the_same_as_the_whole_log(
    blocks: list[tuple[str, int]], more: int
) -> None:
    limit = LIMIT + more
    log = "".join(block * times for block, times in blocks)

    sent = needed_part(log, limit)

    assert len(sent) <= limit
    assert sent in log
    assert _shown(sent) == _shown(log)
