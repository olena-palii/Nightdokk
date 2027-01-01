import pytest

from comment_model import GUARANTEES, Model, Protection, State
from every_order import explore

EVERY_FAILURE = State(failures=2, restarts=1)
BROKEN_WITHOUT = {
    Protection.LOOKS_FOR_ITS_MARK: "an answer was written twice",
    Protection.KNOWS_WHAT_WAS_SENT: "a comment went to the agent again",
    Protection.ANSWERS_AFTER_THE_WORK: "a comment was answered before the agent worked on it",
    Protection.LOOKS_AFTER_RESOLVING: "a comment gets no answer",
    Protection.KEEPS_WHAT_IT_TOLD: "a comment gets no answer",
    Protection.TELLS_A_NEW_AGENT: "a comment was answered before the agent worked on it",
}


@pytest.mark.parametrize("start", [State(), EVERY_FAILURE], ids=["none", "every failure"])
def test_every_order_of_comments_keeps_every_guarantee(start: State) -> None:
    explored = explore(Model(), start, GUARANTEES)

    assert explored.states > 100
    assert explored.broken == {}


@pytest.mark.parametrize("protection", list(Protection))
def test_the_model_notices_a_missing_protection(protection: Protection) -> None:
    broken = explore(Model(without=protection), EVERY_FAILURE, GUARANTEES).broken

    assert BROKEN_WITHOUT[protection] in broken
