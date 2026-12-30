import pytest

from log_reading_model import Model, Protection, explore


def test_every_cut_off_and_crash_keeps_the_log() -> None:
    explored = explore(Model())

    assert explored.states > 1_000
    assert explored.broken == set()


@pytest.mark.parametrize(
    ("protection", "problem"),
    [
        (Protection.ONLY_EVENTS_COUNT, "an event is lost or repeated"),
        (Protection.TAIL_KEPT, "a saved line is lost, repeated or moved"),
        (Protection.SAVED_LINES_SKIPPED, "a saved line is lost, repeated or moved"),
        (Protection.CHECKPOINT_KEPT, "a saved line is lost, repeated or moved"),
        (Protection.UNFINISHED_REMOVED, "half a line stays in the saved log"),
    ],
)
def test_the_model_notices_a_missing_protection(protection: Protection, problem: str) -> None:
    assert problem in explore(Model(without=protection)).broken
