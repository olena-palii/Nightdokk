from datetime import UTC, datetime, timedelta

from hypothesis import given
from hypothesis import strategies as st

from nightdokk.core.start_pace import StartPace

NOW = datetime(2026, 12, 11, tzinfo=UTC)
LATER = NOW + timedelta(minutes=2)

steps = st.lists(st.tuples(st.sampled_from(["overload", "works"]), st.integers(1, 30)), max_size=30)


def _after(steps: list[tuple[str, int]]) -> StartPace:
    pace, newest = StartPace(), 30
    for kind, agent in steps:
        if kind == "overload":
            pace = pace.after_overload(agent, newest, NOW)
            newest += 1
        else:
            pace = pace.after_working_start(agent)
    return pace


@given(steps)
def test_one_agent_may_always_start_when_the_pause_is_over(steps: list[tuple[str, int]]) -> None:
    assert _after(steps).has_room(0, LATER)


@given(steps)
def test_four_starts_that_work_bring_every_place_back(steps: list[tuple[str, int]]) -> None:
    pace = _after(steps)
    for agent in range(100, 104):
        pace = pace.after_working_start(agent)
    assert pace.is_usual(LATER)


@given(steps, st.integers(1, 30))
def test_nothing_starts_during_the_pause(steps: list[tuple[str, int]], agent: int) -> None:
    pace = _after(steps).after_overload(agent, 100, NOW)
    assert not pace.has_room(0, LATER - timedelta(seconds=1))
    assert not pace.has_room(2, LATER)


@given(st.lists(st.integers(1, 30), min_size=1))
def test_agents_that_started_before_the_overload_take_one_place_together(
    agents: list[int],
) -> None:
    pace = StartPace()
    for agent in agents:
        pace = pace.after_overload(agent, 30, NOW)
    assert pace.has_room(1, LATER)


@given(steps, st.integers(1, 3000))
def test_a_clock_that_went_back_does_not_make_the_pause_longer(
    steps: list[tuple[str, int]], minutes: int
) -> None:
    pace = _after([*steps, ("overload", 1)])
    assert pace.has_room(0, NOW - timedelta(minutes=minutes))
