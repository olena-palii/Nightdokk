from hypothesis import given
from hypothesis import strategies as st

from nightdokk.core.pull_requests import body_from, title_from

LINES = st.text(st.characters(exclude_categories=["C", "Z"]), min_size=1, max_size=200)
TYPES = ("feat", "fix", "perf", "refactor", "docs", "test", "build", "ci", "chore", "revert")


@given(st.lists(LINES, max_size=12))
def test_a_title_is_always_short_and_has_a_known_type(subjects: list[str]) -> None:
    title = title_from(subjects)

    assert len(title) <= 100
    assert title.startswith(TYPES)
    assert ": " in title


@given(st.lists(LINES, max_size=7), LINES)
def test_the_first_fitting_subject_becomes_the_title(others: list[str], text: str) -> None:
    fitting = f"fix(runs)!: {text[:80]}"

    assert title_from([*(f"- {other}" for other in others), fitting]) == fitting


@given(st.lists(LINES, max_size=60))
def test_a_body_has_at_most_8_bullets_and_1200_characters(subjects: list[str]) -> None:
    lines = body_from(subjects).split("\n")

    assert sum(line.startswith("- ") for line in lines) == min(len(subjects), 8)
    assert len("\n".join(lines)) <= 1200
