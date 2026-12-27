import pytest

from update_page_model import Model, Protection, explore


def test_every_open_page_ends_with_the_code_of_the_running_version() -> None:
    explored = explore(Model())

    assert explored.states > 100
    assert explored.broken == set()


@pytest.mark.parametrize("protection", list(Protection))
def test_the_model_notices_a_missing_protection(protection: Protection) -> None:
    explored = explore(Model(without=frozenset({protection})))

    foreign = protection is Protection.COMPARE_OWN_SCRIPTS_ONLY
    broken = (
        "the page reloads for nothing" if foreign else "an old page stays open with a new backend"
    )
    assert broken in explored.broken
