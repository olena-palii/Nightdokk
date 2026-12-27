import pytest

from remote_access_model import Model, Protection, State, explore

TWO_DEVICES = State(connects=2, restarts=2, write_failures=1)
NETWORK = State(connects=2, restarts=1, network_changes=2, write_failures=1)
PORT = State(connects=2, restarts=1, port_changes=2, network_changes=1)
SITE = State(connects=1, restarts=2, site_changes=2, port_changes=1)
STARTS = [TWO_DEVICES, NETWORK, PORT, SITE]

LOST = "a connected device is lost at a restart"
COMES_BACK = "a removed device can come back"
ELSEWHERE = "a device is let in at another address"
DISAGREE = "the running Nightdokk and the database disagree"
BROKEN_WITHOUT = {
    Protection.SAVED_FIRST: COMES_BACK,
    Protection.COOKIE_AFTER_SAVE: LOST,
    Protection.ONE_WRITE: DISAGREE,
    Protection.ONE_AT_A_TIME: DISAGREE,
    Protection.PORT_KEPT: LOST,
    Protection.ABSENCE_IS_NO_ADDRESS: LOST,
    Protection.NEW_ADDRESS_FORGETS: ELSEWHERE,
    Protection.SAVED_BEFORE_SERVING: ELSEWHERE,
    Protection.TRIES_AGAIN: "access that is on stays closed for ever",
    Protection.STOP_IS_NOT_OFF: LOST,
}


@pytest.mark.parametrize("start", STARTS, ids=["two devices", "network", "port", "site"])
def test_every_order_of_changes_keeps_every_guarantee(start: State) -> None:
    explored = explore(Model(), start)

    assert explored.states > 1_000
    assert explored.broken == {}


@pytest.mark.parametrize("protection", list(Protection))
def test_the_model_notices_a_missing_protection(protection: Protection) -> None:
    model = Model(without=protection)
    assert any(BROKEN_WITHOUT[protection] in explore(model, start).broken for start in STARTS)
