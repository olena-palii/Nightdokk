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
        (Protection.TAIL_REMOVED, "the saved log differs from the log"),
        (Protection.CHECKPOINT_KEPT, "the saved log differs from the log"),
    ],
)
def test_the_model_notices_a_missing_protection(protection: Protection, problem: str) -> None:
    assert problem in explore(Model(without=protection)).broken
