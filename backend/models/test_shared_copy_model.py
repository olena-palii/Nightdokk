import pytest

from shared_copy_model import Model, Protection, explore

BREAKS = {
    Protection.WAITING_KEEPS_COPY: "the copy of a session that is not archived is deleted",
    Protection.EVERY_SESSION_IS_OLD_ENOUGH: "the copy is deleted too early",
    Protection.ARCHIVES_END_THE_RUN: "the copy of a session that is not archived is deleted",
    Protection.FETCH_BEFORE_DELETE: "commits are deleted before they are fetched",
    Protection.FILES_FOLLOW_THEIR_OWN_SESSION: "saved files are deleted too early",
}


def test_no_order_deletes_files_too_early_or_keeps_them_for_ever() -> None:
    explored = explore(Model())
    assert explored.broken == set()
    assert explored.states > 1_000


@pytest.mark.parametrize("protection", Protection)
def test_every_protection_is_needed(protection: Protection) -> None:
    assert BREAKS[protection] in explore(Model(without=protection)).broken
