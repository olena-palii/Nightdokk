import pytest

from update_try_model import Backend, Model, Phase, Protection, Quality, Step, explore

NEVER_READY = {Phase.FAILED}
BOTH = {Phase.DONE, Phase.FAILED}
UNKNOWN = "the old version runs on a database it does not know"
MISSING = [
    (Protection.TRY_ON_A_COPY, Quality.GOOD, "a version that never answered opens the database"),
    (
        Protection.TRY_ON_A_COPY,
        Quality.FAILS_AT_ONCE,
        "a version that failed on the copy opens the database",
    ),
    (
        Protection.IMAGE_BEFORE_READY,
        Quality.GOOD,
        "the new version starts agents in an old image",
    ),
    (Protection.OWN_FILE, Quality.FAILS_AFTER_MIGRATING, UNKNOWN),
    (Protection.NO_JOBS, Quality.GOOD, "the try touches running agents"),
    (Protection.LOCK, Quality.GOOD, "two backends use the database"),
    (
        Protection.SAVE_BEFORE_THE_STOP,
        Quality.GOOD,
        "the old version is stopped but nothing switches",
    ),
    (Protection.CHECK_UNDER_THE_LOCK, Quality.GOOD, UNKNOWN),
    (Protection.SAVE_AFTER_THE_START, Quality.GOOD, UNKNOWN),
    (Protection.ONLY_THE_PAGE, Quality.GOOD, "the result names the wrong version"),
]

SECOND_LOOKS = [Protection.SAVE_AGAIN, Protection.GO_ON_WHEN_SAVED, Protection.SEE_A_CUT]


@pytest.mark.parametrize("migrations", [0, 2])
@pytest.mark.parametrize("quality", Quality)
def test_every_order_keeps_the_guarantees(quality: Quality, migrations: int) -> None:
    explored = explore(Model(quality, migrations))

    assert explored.states > 100
    assert explored.broken == {}
    assert explored.ends == (BOTH if quality is Quality.GOOD else NEVER_READY)


@pytest.mark.parametrize("migrations", [0, 2])
@pytest.mark.parametrize("quality", Quality)
def test_every_update_ends_except_the_one_that_is_accepted(
    quality: Quality, migrations: int
) -> None:
    never_end = explore(Model(quality, migrations)).never_end

    accepted = quality is Quality.ONLY_REAL_AFTER_MIGRATING and migrations > 0
    assert bool(never_end) == accepted
    assert all(state.tried and state.migrations > 0 for state in never_end)


@pytest.mark.parametrize("migrations", [0, 2])
def test_a_left_backend_that_never_ends_is_the_only_other_thing_that_holds_up_an_update(
    migrations: int,
) -> None:
    explored = explore(Model(migrations=migrations, left_backend_ends=False))

    assert explored.broken == {}
    assert explored.never_end
    assert {state.step for state in explored.never_end} <= {Step.OFF, Step.CHOOSE, Step.JUDGE}
    assert all(state.backend is not Backend.NONE for state in explored.never_end)


@pytest.mark.parametrize(("protection", "quality", "problem"), MISSING)
def test_the_model_notices_a_missing_protection(
    protection: Protection, quality: Quality, problem: str
) -> None:
    assert problem in explore(Model(quality, without=protection)).broken


@pytest.mark.parametrize("protection", SECOND_LOOKS)
def test_without_a_second_look_at_what_is_saved_an_update_can_stay_open(
    protection: Protection,
) -> None:
    assert explore(Model(without=protection)).never_end


@pytest.mark.parametrize("quality", [Quality.FAILS_AT_ONCE, Quality.FAILS_AFTER_MIGRATING])
def test_a_version_that_fails_on_the_copy_never_opens_the_database(quality: Quality) -> None:
    without_the_rule = explore(Model(quality, without=Protection.CHECK_UNDER_THE_LOCK))

    assert without_the_rule.states > 100
    assert without_the_rule.broken == {}
    assert without_the_rule.never_end == set()


def test_an_update_of_only_the_page_keeps_the_guarantees_without_a_stop() -> None:
    explored = explore(Model(migrations=0, only_the_page=True))

    assert explored.states > 100
    assert explored.broken == {}
    assert explored.ends == BOTH
    assert explored.never_end == set()


def test_a_page_that_is_shown_after_the_result_can_stay_the_old_one() -> None:
    model = Model(migrations=0, only_the_page=True, without=Protection.SHOW_BEFORE_SAVE)

    assert "the result names the wrong version" in explore(model).broken


def test_a_corrected_version_ends_every_update_and_never_opens_the_way_to_old_code() -> None:
    quality = Quality.ONLY_REAL_AFTER_MIGRATING
    explored = explore(Model(quality, corrections=True))

    assert explored.broken == {}
    assert explored.ends == BOTH
    assert explored.never_end
    assert not any(state.corrected for state in explored.never_end)


def test_a_broken_guarantee_is_shown_with_the_steps_that_lead_to_it() -> None:
    steps = explore(Model(without=Protection.NO_JOBS)).broken["the try touches running agents"]

    assert steps == ["npm run update", "the copy is made", "the try stops containers"]
