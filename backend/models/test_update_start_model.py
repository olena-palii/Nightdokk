import pytest

from update_start_model import Model, Protection, explore

ALONE = [
    (Protection.ONE_LOCK, "two updates prepare at once"),
    (Protection.SEE_A_CUT, "a cut update is shown as going on"),
    (Protection.OWN_SESSION, "a restart of the backend ends the update"),
    (Protection.ANSWER_AFTER_THE_FIRST_WORD, "a press is answered as if nothing began"),
    (Protection.WAIT_FOR_A_READER, "a reader of the status gets in the way"),
    (Protection.SETTLE_BESIDE_A_READER, "a reader of the status gets in the way"),
    (Protection.READERS_SHARE_THE_LOCK, "a cut update is shown as going on"),
]


def test_every_start_leads_to_one_update_with_a_true_answer() -> None:
    states, broken = explore(Model())

    assert states > 100
    assert broken == set()


@pytest.mark.parametrize(("protection", "problem"), ALONE)
def test_the_model_notices_a_missing_protection(protection: Protection, problem: str) -> None:
    _, broken = explore(Model(without=frozenset({protection})))

    assert problem in broken
