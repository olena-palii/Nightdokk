from hypothesis import given
from hypothesis import strategies as st

from nightdokk.core.secret_search import FoundSecret, secrets_report

FOUND = st.builds(
    FoundSecret, rule=st.sampled_from(["token", "key"]), where=st.sampled_from(["a:1", "b:2", "c"])
)


@given(st.lists(FOUND, min_size=1, max_size=12), st.integers(1, 8))
def test_a_report_names_each_secret_once_in_order_up_to_the_limit(
    found: list[FoundSecret], limit: int
) -> None:
    named = [
        line for line in secrets_report(found, limit).split("\n") if line.startswith("A secret (")
    ]
    places = sorted(set(found), key=found.index)

    assert named == [f"A secret ({each.rule}) in {each.where}" for each in places][:limit]
