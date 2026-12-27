import pytest

from update_model import Model, Phase, Protection, explore


def test_every_order_of_an_update_ends_with_a_healthy_version_and_all_work() -> None:
    explored = explore(Model())

    assert explored.states > 100
    assert explored.broken == set()
    assert explored.ends == {Phase.DONE, Phase.FAILED}


@pytest.mark.parametrize(
    ("protections", "problem"),
    [
        ({Protection.END_THE_OLD_FIRST}, "saved work is lost"),
        ({Protection.COPY_AGAIN_AFTER_A_CUT}, "saved work is lost"),
        ({Protection.MARK_BEFORE_THE_START}, "old code runs on the new schema"),
        ({Protection.MARK_BEFORE_OPENING}, "saved work is lost"),
        ({Protection.RESTORE_A_MIGRATED_DATABASE}, "old code runs on the new schema"),
        (
            {Protection.KEEP_WHAT_IS_NOT_MIGRATED, Protection.USE_UP_THE_COPY},
            "saved work is lost",
        ),
        ({Protection.LOCK_THE_DATABASE}, "the database is replaced under a backend"),
    ],
)
def test_the_model_notices_a_missing_protection(protections: set[Protection], problem: str) -> None:
    assert problem in explore(Model(without=frozenset(protections))).broken
