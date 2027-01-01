from uuid import UUID

import pytest
from hypothesis import given
from hypothesis import strategies as st

from nightdokk.core.run_pull_requests import NoPullRequests

COMMITS = st.text("0123456789abcdef", min_size=40, max_size=40)


@given(st.uuids(), COMMITS)
def test_without_github_no_run_has_a_pull_request_and_none_is_asked_for(
    run_id: UUID, commit: str
) -> None:
    assert NoPullRequests().facts(run_id, commit) is None
    with pytest.raises(ValueError, match=commit):
        NoPullRequests().add(run_id, commit)
