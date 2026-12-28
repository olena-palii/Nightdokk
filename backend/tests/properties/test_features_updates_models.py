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
    def kinds(paths: list[str]) -> tuple[str, ...]:
        return kinds_of(paths, STARTS, starts_again=False)

    assert set(kinds([*some, *more])) == {*kinds(some), *kinds(more)}
    assert kinds([*some, *more]) == kinds([*more, *some, *some])


@given(CHANGES, st.booleans())
def test_work_at_the_computer_is_named_exactly_when_it_is_needed(
    paths: list[str], starts_again: bool
) -> None:
    kinds = kinds_of(paths, STARTS, starts_again=starts_again)

    assert ("start_scripts" in kinds) == starts_again
    assert ("image" in kinds) == any(path.startswith("containers/") for path in paths)
