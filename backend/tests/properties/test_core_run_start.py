from hypothesis import given
from hypothesis import strategies as st

from nightdokk.core.run_start import (
    built_in_profile,
    normalize_tags,
    run_prompt,
    run_title,
)

TASKS = st.text().filter(lambda text: text.strip() != "")


@given(st.lists(st.text()))
def test_tags_are_clean_and_without_duplicates(tags: list[str]) -> None:
    result = normalize_tags(tags)
    assert len(set(result)) == len(result)
    assert all(tag and tag == " ".join(tag.split()) for tag in result)
    assert normalize_tags(list(result)) == result
    assert set(result) == {" ".join(tag.split()) for tag in tags} - {""}


@given(TASKS | st.text(alphabet="ab ", min_size=81, max_size=200).map(lambda text: "a" + text))
def test_the_title_is_one_short_line(task: str) -> None:
    title = run_title(task)
    assert title and "\n" not in title
    assert len(title) <= 80


def test_only_a_title_over_80_characters_is_cut() -> None:
    assert run_title("a" * 80) == "a" * 80
    assert run_title("a" * 81) == "a" * 79 + "…"


@given(TASKS)
def test_the_task_reaches_the_prompt_unchanged(task: str) -> None:
    assert run_prompt(task).endswith(f"<task>\n{task}\n</task>\n")


@given(TASKS)
def test_the_agent_is_told_to_stay_on_its_branch_before_it_reads_the_task(task: str) -> None:
    instructions = run_prompt(task).removesuffix(f"<task>\n{task}\n</task>\n")
    assert "do not switch to another one" in instructions
    assert "do not amend, rebase or reset commits from before this session" in instructions


@given(TASKS)
def test_the_built_in_profile_gets_the_prompt_and_asks_for_approval(task: str) -> None:
    profile = built_in_profile(task)
    assert profile.prompt == run_prompt(task)
    assert profile.needs_approval
