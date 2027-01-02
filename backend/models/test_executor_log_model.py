import pytest

from executor_log_model import Model, Protection, State, explore, logs

LONG_LOG = [State(log, failures=2, restarts=1) for log in logs(3, 0)]
MANY_FAILURES = [State(log, failures=3, restarts=1) for log in logs(2, 0)]
ARCHIVED = [State(log, failures=2, restarts=1, ends=1) for log in logs(2, 0)]
TWO_CONTAINERS = [State(log, failures=2, ends=2) for log in logs(2, 1)]
TWO_AND_A_RESTART = [State(log, failures=2, restarts=1, ends=2) for log in logs(1, 1)]

WRITTEN_TWICE = "no line is written twice or moved"
LINE_LOST = "no written line is lost"
HALF_A_LINE = "no half line stays in the log"
AFTER_THE_ARCHIVE = "nothing is written after the log is archived"
BROKEN_WITHOUT = {
    Protection.FILE_FIRST: (
        TWO_AND_A_RESTART,
        "no line of a log that was read to its end is missing",
    ),
    Protection.FLUSHED: (LONG_LOG, LINE_LOST),
    Protection.FLUSHED_WHEN_OPENED: (LONG_LOG, LINE_LOST),
    Protection.OPENED_AGAIN: (LONG_LOG, HALF_A_LINE),
    Protection.LINES_BY_REQUEST: (LONG_LOG, WRITTEN_TWICE),
    Protection.TAKES_TURNS: (ARCHIVED, AFTER_THE_ARCHIVE),
    Protection.SESSION_TURN_FIRST: (ARCHIVED, "nothing waits for ever"),
    Protection.LOOKS_FIRST: (ARCHIVED, AFTER_THE_ARCHIVE),
    Protection.ONE_LOOK_PER_WRITE: (TWO_CONTAINERS, WRITTEN_TWICE),
    Protection.LOOKS_AGAIN: (TWO_CONTAINERS, "no event is lost or handled twice"),
    Protection.ONE_SERVER: (LONG_LOG, WRITTEN_TWICE),
    Protection.MARKER_FIRST: (LONG_LOG, HALF_A_LINE),
    Protection.MARKER_FLUSHED: (LONG_LOG, WRITTEN_TWICE),
    Protection.MARKER_KEPT: (LONG_LOG, WRITTEN_TWICE),
    Protection.HALF_LINE_REMOVED: (LONG_LOG, HALF_A_LINE),
    Protection.HALF_LINE_OF_ANY_CONTAINER: (TWO_AND_A_RESTART, HALF_A_LINE),
    Protection.ARCHIVE_REMOVES_HALF_LINE: (ARCHIVED, HALF_A_LINE),
    Protection.CUT_FLUSHED: (ARCHIVED, HALF_A_LINE),
    Protection.WRITTEN_LINES_SKIPPED: (LONG_LOG, WRITTEN_TWICE),
    Protection.TAIL_KEPT: (LONG_LOG, LINE_LOST),
    Protection.ONLY_EVENTS_COUNT: (LONG_LOG, WRITTEN_TWICE),
}


@pytest.mark.parametrize(
    "starts",
    [LONG_LOG, MANY_FAILURES, ARCHIVED, TWO_CONTAINERS, TWO_AND_A_RESTART],
    ids=["long log", "many failures", "archived", "two containers", "two and a restart"],
)
def test_every_order_of_steps_keeps_the_log(starts: list[State]) -> None:
    explored = explore(Model(), starts)

    assert explored.states > 10_000
    assert explored.broken == {}


@pytest.mark.parametrize("protection", list(Protection))
def test_the_model_notices_a_missing_protection(protection: Protection) -> None:
    starts, guarantee = BROKEN_WITHOUT[protection]

    assert guarantee in explore(Model(without=protection), starts).broken
