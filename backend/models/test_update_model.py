from itertools import product

import pytest

from update_model import Model, Phase, Protection, Version, explore

ALONE = [
    (Protection.COPY_AGAIN_AFTER_A_CUT, "saved work is lost"),
    (Protection.MARK_BEFORE_THE_START, "old code runs on the new schema"),
    (Protection.WATCH_BEFORE_THE_CHOICE, "a version that was never healthy is chosen"),
    (Protection.WATCH_BEFORE_THE_CHOICE, "the new version is chosen on the old schema"),
    (Protection.MARK_BEFORE_OPENING, "saved work is lost"),
    (Protection.RESTORE_A_MIGRATED_DATABASE, "old code runs on the new schema"),
    (Protection.KEEP_WHAT_IS_NOT_MIGRATED, "saved work is lost"),
    (Protection.KEEP_THE_COPY_UNTIL_SAVED, "the user is not told that the database was replaced"),
    (Protection.REFUSE_A_HALF_RESTORED_DATABASE, "a database is opened without its log"),
    (Protection.WRITE_THE_LOG_FIRST, "a database is opened without its log"),
    (Protection.LOCK_THE_DATABASE, "the database is replaced under a backend"),
    (Protection.ASK_AGAIN_WHILE_CLAIMED, "a claimed version is forgotten"),
]


def test_every_end_of_an_update_is_a_healthy_version_with_all_work() -> None:
    explored = explore(Model())

    assert explored.states > 100
    assert explored.broken == set()
    assert explored.ends == set(product(Version, (Phase.DONE, Phase.FAILED)))


def test_an_end_can_be_reached_from_every_state() -> None:
    assert explore(Model()).stuck == set()


@pytest.mark.parametrize(("protection", "problem"), ALONE)
def test_the_model_notices_a_missing_protection(protection: Protection, problem: str) -> None:
    assert problem in explore(Model(without=frozenset({protection}))).broken


def test_an_update_that_damaged_the_database_ends_only_with_the_copy_put_back() -> None:
    refused = frozenset({Protection.RESTORE_A_DAMAGED_DATABASE})

    assert explore(Model(without=refused)).stuck != set()


def test_the_lock_keeps_the_work_when_the_old_backend_is_not_ended_first() -> None:
    not_ended = frozenset({Protection.END_THE_OLD_FIRST})

    assert explore(Model(without=not_ended)).broken == set()


def test_ending_the_old_backend_first_keeps_the_work_without_the_lock() -> None:
    no_lock = frozenset({Protection.LOCK_THE_DATABASE})
    neither = no_lock | {Protection.END_THE_OLD_FIRST}

    assert explore(Model(without=no_lock, failures=0)).broken == set()
    assert "saved work is lost" in explore(Model(without=neither, failures=0)).broken


def test_a_version_claimed_during_a_start_is_forgotten_unless_asked_for_again() -> None:
    asked_once = frozenset({Protection.ASK_AGAIN_WHILE_CLAIMED})

    assert explore(Model(failures=0)).broken == set()
    assert explore(Model(without=asked_once, failures=0)).broken == {
        "a claimed version is forgotten"
    }
