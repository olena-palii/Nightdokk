import pytest

from server_move_model import Model, Protection, explore

ALONE = [
    (Protection.CHECK_AGAIN, "the new server runs although the move was taken back"),
    (Protection.NEW_HOLDS_OLD_LOCK, "both servers run"),
    (Protection.LOCKS_BEFORE_OLD_DATA, "both servers run"),
    (Protection.BACK_HOLDS_NEW_LOCK, "the new server runs although the move was taken back"),
    (Protection.COPY_HOLDS_OLD_LOCK, "the old server runs while its data is copied"),
    (Protection.MOVE_SEES_LEFT_OLD, "the old server runs while its data is copied"),
    (Protection.BACK_SEES_LEFT_NEW, "the new server runs although the move was taken back"),
]


def test_the_two_servers_never_run_at_once() -> None:
    states, broken = explore(Model())

    assert states > 1000
    assert broken == set()


@pytest.mark.parametrize(("protection", "problem"), ALONE)
def test_the_model_notices_a_missing_protection(protection: Protection, problem: str) -> None:
    _, broken = explore(Model(without=frozenset({protection})))

    assert problem in broken


LIMITS = [
    pytest.param(Model(old_beside_left_new=True), id="an old version beside a left new server"),
    pytest.param(Model(new_beside_left_old=True), id="a new version beside a left old server"),
]


@pytest.mark.parametrize("model", LIMITS)
def test_a_start_does_not_see_the_other_server_without_its_scripts(model: Model) -> None:
    _, broken = explore(model)

    assert "both servers run" in broken
