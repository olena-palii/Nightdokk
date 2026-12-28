from hypothesis import given
from hypothesis import strategies as st

from nightdokk.features.updates.models import kinds_of

STARTS = ("scripts/run.mjs", "scripts/site.mjs")
PATHS = st.sampled_from(
    [*STARTS, "frontend/src/App.tsx", "backend/uv.lock", "containers/Containerfile", "SPEC.md"]
) | st.text(max_size=20)
CHANGES = st.lists(PATHS, max_size=8)


@given(CHANGES, CHANGES)
def test_more_changes_never_hide_a_kind(some: list[str], more: list[str]) -> None:
    kinds = kinds_of([*some, *more], STARTS)

    assert set(kinds) == {*kinds_of(some, STARTS), *kinds_of(more, STARTS)}
    assert kinds == kinds_of([*more, *some, *some], STARTS)


@given(CHANGES)
def test_work_at_the_computer_is_named_exactly_when_its_files_change(paths: list[str]) -> None:
    kinds = kinds_of(paths, STARTS)

    assert ("start_scripts" in kinds) == any(path in STARTS for path in paths)
    assert ("image" in kinds) == any(path.startswith("containers/") for path in paths)
