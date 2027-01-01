import pytest

from script_takeover_model import Model, Phase, Protection, Quality, explore

MISSING = [
    (Protection.WAIT_FOR_THE_END, Quality.GOOD, "two scripts run at once"),
    (
        Protection.END_WHAT_IS_LEFT,
        Quality.SCRIPTS_CRASH_WITH_A_BACKEND,
        "a stop leaves a backend behind",
    ),
    (Protection.GO_BACK, Quality.SCRIPTS_CRASH_AT_ONCE, "Nightdokk ends by itself"),
    (
        Protection.TELL_THE_FAILURE,
        Quality.SCRIPTS_CRASH_WITH_A_BACKEND,
        "a failed version is tried again and again",
    ),
    (Protection.REMEMBER_A_STOP, Quality.GOOD, "something starts after a stop"),
    (Protection.OWN_SCRIPTS, Quality.GOOD, "a version runs with the scripts of another"),
    (
        Protection.OPEN_BEFORE_THE_RESULT,
        Quality.SITE_DOES_NOT_OPEN,
        "a bad update counts as done",
    ),
    (
        Protection.STOP_BESIDE_A_BACKEND,
        Quality.SCRIPTS_CRASH_WITH_A_BACKEND,
        "something starts beside a backend that the keeper knows",
    ),
]


@pytest.mark.parametrize("quality", Quality)
def test_every_order_keeps_the_guarantees(quality: Quality) -> None:
    explored = explore(Model(quality))

    assert explored.states > 100
    assert explored.broken == {}
    assert (Phase.DONE if quality is Quality.GOOD else Phase.FAILED) in explored.ends


@pytest.mark.parametrize("quality", Quality)
def test_only_scripts_that_were_installed_without_a_keeper_can_hold_up_a_start(
    quality: Quality,
) -> None:
    never_end = explore(Model(quality)).never_end

    assert all(state.trouble > 0 and state.phase is Phase.DONE for state in never_end)


@pytest.mark.parametrize(("protection", "quality", "problem"), MISSING)
def test_the_model_notices_a_missing_protection(
    protection: Protection, quality: Quality, problem: str
) -> None:
    assert problem in explore(Model(quality, protection)).broken


def test_without_a_deadline_scripts_that_hang_hold_up_the_update() -> None:
    never_end = explore(Model(Quality.SCRIPTS_HANG, Protection.DEADLINE)).never_end

    assert any(state.trouble == 0 and state.phase is Phase.TRYING for state in never_end)
