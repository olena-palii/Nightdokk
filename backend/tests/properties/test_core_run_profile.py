import json

import pytest
from hypothesis import given
from hypothesis import strategies as st
from pydantic import ValidationError

from nightdokk.core.run_profile import RunProfile, parse_profile

NAMES = st.text(min_size=1)
PROFILES = st.builds(
    RunProfile,
    name=NAMES,
    provider=NAMES,
    mode=NAMES,
    agent=NAMES,
    prompt=NAMES,
    needs_approval=st.booleans(),
)


def _graph(profile: RunProfile, *, by_default: bool, after: str) -> dict[str, object]:
    chosen = {"provider": profile.provider, "mode": profile.mode}
    step = {
        "id": "last",
        "agent": profile.agent,
        "prompt": profile.prompt,
        "needs_graphics": False,
        "human_gate": profile.needs_approval,
        "max_retries": None,
        "on_success": after,
        "on_failure": "first",
        **(dict.fromkeys(chosen) if by_default else chosen),
    }
    first = {**step, "id": "first", "on_success": "last", "prompt": "Plan it."}
    return {
        "version": 1,
        "name": profile.name,
        "description": "",
        "defaults": {**(chosen if by_default else dict.fromkeys(chosen)), "max_retries": 2},
        "steps": [first, step],
    }


@given(PROFILES, NAMES)
def test_a_stored_profile_is_read_as_it_was_saved(profile: RunProfile, step_id: str) -> None:
    assert parse_profile(profile.model_dump_json(), step_id) == profile


@given(PROFILES, st.booleans())
def test_the_last_step_of_an_older_workflow_is_read_as_a_profile(
    profile: RunProfile, by_default: bool
) -> None:
    graph = _graph(profile, by_default=by_default, after="done")

    assert parse_profile(json.dumps(graph), "last") == profile


@given(PROFILES, st.sampled_from(["first", "last"]))
def test_a_step_that_another_one_follows_is_refused(profile: RunProfile, step_id: str) -> None:
    graph = json.dumps(_graph(profile, by_default=True, after="first"))

    with pytest.raises(ValueError, match="no longer runs workflows of several steps"):
        parse_profile(graph, step_id)


@given(PROFILES)
def test_a_step_that_the_workflow_does_not_have_is_refused(profile: RunProfile) -> None:
    graph = json.dumps(_graph(profile, by_default=True, after="done"))

    with pytest.raises(ValueError, match="has no step 'other'"):
        parse_profile(graph, "other")


@given(st.integers().filter(lambda version: version not in (1, 2)))
def test_a_profile_of_another_version_is_refused(version: int) -> None:
    with pytest.raises(ValidationError):
        parse_profile(json.dumps({"version": version}), "implement")
