from hypothesis import given
from hypothesis import strategies as st
from pydantic import ValidationError

from nightdokk.features.issues.models import NewIssue


@given(st.lists(st.text(max_size=50), max_size=20))
def test_an_issue_keeps_clean_tags_without_duplicates(tags: list[str]) -> None:
    try:
        issue = NewIssue(title="T", priority="P2", tags=tags)
    except ValidationError:
        raise AssertionError("tags within the limits are accepted") from None
    assert len(set(issue.tags)) == len(issue.tags)
    assert all(tag and tag == " ".join(tag.split()) for tag in issue.tags)
    assert {word for tag in tags for word in tag.split()} == {
        word for tag in issue.tags for word in tag.split()
    }
    assert NewIssue(title="T", priority="P2", tags=list(issue.tags)).tags == issue.tags
