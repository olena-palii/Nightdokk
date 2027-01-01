import pytest

from executor_container_model import IDLE, Container, Model, Protection, State, explore

FIRST_START = State()
NEXT_TURN = State(
    session="paused",
    saved=1,
    containers=(Container(attempt=0, agent="exited", runs=1),),
    attempt=0,
    turn="",
    launch=IDLE,
    launches=2,
)
ANSWERS_LOST = FIRST_START._replace(lost=2, launches=1, stops=1)
RESTART = FIRST_START._replace(lost=1, failures=1, restarts=1)
NEXT_ANSWERS_LOST = NEXT_TURN._replace(lost=2)
NEXT_FAILURES = NEXT_TURN._replace(lost=1, failures=1, save_failures=1)
NEXT_RESTART = NEXT_TURN._replace(lost=1, restarts=1)

TWO_AGENTS = "two agents never work on one task at once"
AFTER_A_CANCEL = "after a cancel no agent runs"
STARTED_LATE = "no start is sent after a cancel is saved"
ITS_OWN = "a session follows only the agent of its own attempt"
NOT_FAILED = "a lost answer fails no session"
BROKEN_WITHOUT = {
    Protection.ATTEMPT_ID: (NEXT_ANSWERS_LOST, ITS_OWN),
    Protection.LOST_IS_NOT_FAILED: (ANSWERS_LOST, NOT_FAILED),
    Protection.STARTED_ONCE: (ANSWERS_LOST, "no agent is started twice"),
    Protection.SEEN_AT_WORK_KEPT: (
        ANSWERS_LOST,
        "an agent that was seen at work is not replaced",
    ),
    Protection.CLEARED_FIRST: (ANSWERS_LOST, TWO_AGENTS),
    Protection.OLD_STOPPED_FIRST: (NEXT_RESTART, TWO_AGENTS),
    Protection.LOOKS_BEFORE_START: (ANSWERS_LOST, STARTED_LATE),
    Protection.SENT_WITH_THE_LOOK: (ANSWERS_LOST, STARTED_LATE),
    Protection.CANCEL_WAITS: (ANSWERS_LOST, AFTER_A_CANCEL),
    Protection.LOST_STOP_REPEATED: (ANSWERS_LOST, AFTER_A_CANCEL),
    Protection.UNSTARTED_REMOVED: (RESTART, AFTER_A_CANCEL),
    Protection.CLEANUP: (ANSWERS_LOST, "in the end every unneeded container is removed"),
    Protection.CLEANUP_TAKES_TURNS: (ANSWERS_LOST, NOT_FAILED),
    Protection.UNSTARTED_NOT_FOLLOWED: (RESTART, ITS_OWN),
}


@pytest.mark.parametrize(
    "start",
    [ANSWERS_LOST, RESTART, NEXT_ANSWERS_LOST, NEXT_FAILURES, NEXT_RESTART],
    ids=["answers lost", "restart", "next, answers lost", "next, failures", "next, restart"],
)
def test_every_order_of_messages_keeps_every_guarantee(start: State) -> None:
    explored = explore(Model(), start)

    assert explored.states > 5_000
    assert explored.broken == {}


@pytest.mark.parametrize("protection", list(Protection))
def test_the_model_notices_a_missing_protection(protection: Protection) -> None:
    start, guarantee = BROKEN_WITHOUT[protection]

    assert guarantee in explore(Model(without=protection), start).broken
