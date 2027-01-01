import pytest

from executor_container_model import IDLE, Container, Model, Protection, State, explore

FIRST_START = State()
NEXT_TURN = State(
    session="paused",
    saved=1,
    containers=(Container(attempt=0, launch=0, agent="ended", runs=1),),
    attempt=0,
    launched=0,
    turn="",
    launch=IDLE,
    launches=2,
)
ANSWERS_LOST = FIRST_START._replace(lost=2, launches=1, stops=1)
RESTART = FIRST_START._replace(lost=1, failures=1, restarts=1)
UNSAVED_RESTART = FIRST_START._replace(lost=1, save_failures=1, restarts=1)
NEXT_ANSWERS_LOST = NEXT_TURN._replace(lost=2)
NEXT_FAILURES = NEXT_TURN._replace(lost=1, failures=1, save_failures=1)
NEXT_RESTART = NEXT_TURN._replace(lost=1, restarts=1)

TWO_AGENTS = "two agents never work in one session at once"
AFTER_A_CANCEL = "after a cancel no agent runs"
STARTED_LATE = "no start is sent after a cancel is saved"
ITS_OWN = "a session follows only the agent of its own attempt"
REPLACED = "a launch does not replace an agent that it saw started"
FOLLOWS_STOPPED = "only a crash lets a session follow an agent that we stopped"
NOT_FAILED = "a lost answer fails no session"
BROKEN_WITHOUT = {
    Protection.ATTEMPT_ID: (NEXT_ANSWERS_LOST, ITS_OWN),
    Protection.LOST_IS_NOT_FAILED: (ANSWERS_LOST, NOT_FAILED),
    Protection.STARTED_ONCE: (ANSWERS_LOST, "no agent is started twice"),
    Protection.SEEN_AT_WORK_KEPT: (ANSWERS_LOST, REPLACED),
    Protection.REMOVAL_IS_FINAL: (ANSWERS_LOST, FOLLOWS_STOPPED),
    Protection.CLEARED_FIRST: (ANSWERS_LOST, TWO_AGENTS),
    Protection.OLD_STOPPED_FIRST: (NEXT_RESTART, TWO_AGENTS),
    Protection.LOOKS_BEFORE_START: (ANSWERS_LOST, STARTED_LATE),
    Protection.SENT_WITH_THE_LOOK: (ANSWERS_LOST, STARTED_LATE),
    Protection.CANCEL_WAITS: (ANSWERS_LOST, AFTER_A_CANCEL),
    Protection.LOST_STOP_REPEATED: (ANSWERS_LOST, AFTER_A_CANCEL),
    Protection.UNSTARTED_REMOVED: (RESTART, "no agent runs once its branch is fetched"),
    Protection.CLEANUP: (ANSWERS_LOST, "in the end every unneeded container is removed"),
    Protection.CLEANUP_TAKES_TURNS: (ANSWERS_LOST, FOLLOWS_STOPPED),
    Protection.UNSTARTED_NOT_FOLLOWED: (RESTART, ITS_OWN),
}


@pytest.mark.parametrize(
    "start",
    [ANSWERS_LOST, RESTART, UNSAVED_RESTART, NEXT_ANSWERS_LOST, NEXT_FAILURES, NEXT_RESTART],
    ids=[
        "answers lost",
        "restart",
        "unsaved, restart",
        "next, answers lost",
        "next, failures",
        "next, restart",
    ],
)
def test_every_order_of_messages_keeps_every_guarantee(start: State) -> None:
    explored = explore(Model(), start)

    assert explored.states > 5_000
    assert explored.broken == {}


@pytest.mark.parametrize("protection", list(Protection))
def test_the_model_notices_a_missing_protection(protection: Protection) -> None:
    start, guarantee = BROKEN_WITHOUT[protection]

    assert guarantee in explore(Model(without=protection), start).broken
