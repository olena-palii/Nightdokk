import pytest

from run_return_model import Model, Protection, State, explore

EVERY_FAILURE = State(losses=3, silences=1, save_failures=1, start_failures=1, restarts=2)
BROKEN_WITHOUT = {
    Protection.COUNTS_TOGETHER: "a return is counted that no finished round caused",
    Protection.WAITS_FOR_OTHERS: "two work agents of a run work at the same time",
    Protection.STOPS_OTHERS_FIRST: "commits count as fetched, but are only in the clone",
    Protection.WAITS_FOR_THE_LEFTOVER: "an agent works for a run that is over",
    Protection.WAITS_AFTER_A_FAILED_SAVE: "an agent works for a run that is over",
    Protection.TRIES_AGAIN: "a leftover container works for ever",
    Protection.FORGETS_THE_RESULT: "two work agents of a run work at the same time",
    Protection.FORGETS_IT_FIRST: "commits count as fetched, but are only in the clone",
    Protection.KEEPS_A_REFUSAL: "an old answer is sent for a fix that was taken back",
    Protection.LOOKS_AGAIN: "a fetch of the last round stopped the agent of this one",
    Protection.REPLACES_ONCE: "one return starts two new agents",
    Protection.REPLACES_ONCE_EACH_TIME: "one return starts two new agents",
    Protection.SENDS_THE_WORK_BACK: "a run waits for ever",
    Protection.REMEMBERS_THE_NEW_AGENT: "one return starts two new agents",
    Protection.COUNTS_NO_REPLACEMENT: "a return is counted that no finished round caused",
}


@pytest.mark.parametrize("start", [State(), EVERY_FAILURE], ids=["none", "every failure"])
def test_every_order_of_a_return_keeps_every_guarantee(start: State) -> None:
    explored = explore(Model(), start)

    assert explored.states > 50
    assert explored.broken == set()


def test_the_model_notices_a_run_that_waits_for_a_container_nobody_stops() -> None:
    explored = explore(Model(without=Protection.TRIES_AGAIN), EVERY_FAILURE)

    assert explored.broken == {"a run waits for ever", "a leftover container works for ever"}


@pytest.mark.parametrize("protection", list(Protection))
def test_the_model_notices_a_missing_protection(protection: Protection) -> None:
    assert BROKEN_WITHOUT[protection] in explore(Model(without=protection), EVERY_FAILURE).broken
