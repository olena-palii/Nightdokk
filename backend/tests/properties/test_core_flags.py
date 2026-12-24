import pytest
from hypothesis import given
from hypothesis import strategies as st

from nightdokk.core.flags import FeatureFlags, InvalidFeatureFlagError

NAMES = tuple(FeatureFlags().as_dict())
TRUE_WORDS = ("1", "true", "yes", "on")
FALSE_WORDS = ("0", "false", "no", "off")
PADDING = st.text(alphabet=" \t\n", max_size=3)


@st.composite
def spelled(draw: st.DrawFn, words: tuple[str, ...]) -> str:
    word = draw(st.sampled_from(words))
    letters = [draw(st.sampled_from((char.lower(), char.upper()))) for char in word]
    return draw(PADDING) + "".join(letters) + draw(PADDING)


@given(st.dictionaries(st.sampled_from(NAMES), st.booleans()), st.data())
def test_set_flags_are_read_and_the_rest_keep_defaults(
    chosen: dict[str, bool], data: st.DataObject
) -> None:
    env = {
        f"NIGHTDOKK_FF_{name.upper()}": data.draw(spelled(TRUE_WORDS if value else FALSE_WORDS))
        for name, value in chosen.items()
    }
    assert FeatureFlags.from_env_mapping(env).as_dict() == {**FeatureFlags().as_dict(), **chosen}


@given(
    st.sampled_from(NAMES),
    st.text().filter(lambda raw: raw.strip().lower() not in TRUE_WORDS + FALSE_WORDS),
)
def test_any_other_value_is_rejected(name: str, raw: str) -> None:
    with pytest.raises(InvalidFeatureFlagError):
        FeatureFlags.from_env_mapping({f"NIGHTDOKK_FF_{name.upper()}": raw})


@given(
    st.dictionaries(st.text().filter(lambda key: not key.startswith("NIGHTDOKK_FF_")), st.text())
)
def test_unrelated_variables_change_nothing(env: dict[str, str]) -> None:
    assert FeatureFlags.from_env_mapping(env) == FeatureFlags()
