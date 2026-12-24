import pytest
from hypothesis import given
from hypothesis import strategies as st
from pydantic import ValidationError

from nightdokk.core.orchestrator import parse_orchestrator_data


@given(
    st.lists(
        st.from_regex(r"step_[a-z]{1,6}", fullmatch=True), min_size=1, max_size=8, unique=True
    ),
    st.integers(min_value=0, max_value=5),
    st.booleans(),
)
def test_cycle_requires_a_retry_limit(ids: list[str], retries: int, failure_edge: bool) -> None:
    steps = [
        {
            "id": step_id,
            "agent": "coder",
            "prompt": "Run the step.",
            "on_success": ids[index + 1] if index + 1 < len(ids) else "done",
        }
        for index, step_id in enumerate(ids)
    ]
    edge = "on_failure" if failure_edge else "on_success"
    steps[-1][edge] = ids[0]
    raw = {
        "version": 1,
        "name": "cycle",
        "defaults": {"provider": "codex", "mode": "autonomous", "max_retries": retries},
        "steps": steps,
    }
    if retries:
        assert len(parse_orchestrator_data(raw).steps) == len(ids)
    else:
        with pytest.raises(ValidationError, match="Unbounded cycle"):
            parse_orchestrator_data(raw)
    steps[-1][edge] = "done"
    assert len(parse_orchestrator_data(raw).steps) == len(ids)


@st.composite
def workflows(draw: st.DrawFn) -> list[tuple[str, str, int]]:
    count = draw(st.integers(min_value=1, max_value=5))
    targets = st.sampled_from([*(f"s{index}" for index in range(count)), "done"])
    retries = st.integers(min_value=0, max_value=1)
    return [(draw(targets), draw(targets), draw(retries)) for _ in range(count)]


def has_endless_loop(edges: dict[str, set[str]]) -> bool:
    remaining = dict(edges)
    while remaining:
        leaves = [step for step, targets in remaining.items() if not targets & remaining.keys()]
        if not leaves:
            return True
        for step in leaves:
            del remaining[step]
    return False


@given(workflows())
def test_accepts_a_workflow_only_without_an_endless_loop(
    workflow: list[tuple[str, str, int]],
) -> None:
    raw = {
        "version": 1,
        "name": "graph",
        "defaults": {"provider": "codex", "mode": "autonomous"},
        "steps": [
            {
                "id": f"s{index}",
                "agent": "coder",
                "prompt": "Run.",
                "on_success": success,
                "on_failure": failure,
                "max_retries": retries,
            }
            for index, (success, failure, retries) in enumerate(workflow)
        ],
    }
    unlimited = {
        f"s{index}": {success, failure}
        for index, (success, failure, retries) in enumerate(workflow)
        if retries == 0
    }
    if has_endless_loop(unlimited):
        with pytest.raises(ValidationError, match="Unbounded cycle"):
            parse_orchestrator_data(raw)
    else:
        spec = parse_orchestrator_data(raw)
        assert [spec.retry_limit(step) for step in spec.steps] == [step[2] for step in workflow]
