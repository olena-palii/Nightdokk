from collections.abc import Mapping

from hypothesis import strategies as st

from nightdokk.core.ports import ProviderEvent, WarningEvent

_VALUES = st.recursive(
    st.none() | st.booleans() | st.integers() | st.floats(allow_nan=False) | st.text(max_size=20),
    lambda children: (
        st.lists(children, max_size=3) | st.dictionaries(st.text(max_size=8), children, max_size=3)
    ),
    max_leaves=6,
)


def shaped_objects(
    types: tuple[str, ...], fields: tuple[str, ...], key: str = "type"
) -> st.SearchStrategy[dict[str, object]]:
    return st.fixed_dictionaries(
        {key: st.sampled_from(types)}, optional={field: _VALUES for field in fields}
    )


def has_types(line: Mapping[str, object], types: Mapping[str, type]) -> bool:
    return all(line.get(key) is None or isinstance(line[key], types[key]) for key in types)


def reported(events: tuple[ProviderEvent, ...]) -> bool:
    return any(isinstance(event, WarningEvent) for event in events)


def is_json_object(text: str) -> bool:
    return text.lstrip().startswith("{")
