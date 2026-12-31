import pytest

from log_archive_model import Model, Protection, explore


def test_every_order_of_steps_keeps_the_log() -> None:
    explored = explore(Model())

    assert explored.states > 1_000
    assert explored.broken == set()


@pytest.mark.parametrize(
    ("protection", "problem"),
    [
        (Protection.RETRY_AT_START, "a clean start leaves the log uncompressed"),
        (Protection.ONLY_ARCHIVED, "a session that is not archived is touched"),
        (Protection.KEEP_COMPRESSED, "the log is lost"),
        (Protection.SCAN_BEFORE_READERS, "the log is lost"),
        (Protection.SKIP_LIVE_CONTAINER, "a file is read while its container runs"),
        (Protection.COMPRESS_BEFORE_UNLINK, "the log is lost"),
        (Protection.COMPRESS_LAST, "two workers compress one log"),
    ],
)
def test_the_model_notices_a_missing_protection(protection: Protection, problem: str) -> None:
    assert problem in explore(Model(without=protection)).broken
