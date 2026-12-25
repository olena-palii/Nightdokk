import json
import re

from hypothesis import example, given
from hypothesis import strategies as st
from pydantic import BaseModel

from nightdokk.adapters.providers.lines import parse_line, warning_for
from nightdokk.core.ports import ProviderEvent, ToolCallEvent


class _Line(BaseModel):
    type: str


def _read(line: str, event: _Line) -> tuple[ProviderEvent, ...]:
    return (ToolCallEvent(event.type),)


free_text = st.text()
labels = st.fixed_dictionaries(
    {}, optional={"type": free_text, "event": free_text, "subtype": free_text}
)
nested_labels = st.fixed_dictionaries(
    {},
    optional={
        "item": st.fixed_dictionaries({"type": free_text}),
        "step_update": st.fixed_dictionaries({"step_type": free_text}),
        "result": st.fixed_dictionaries({"status": free_text}),
    },
)
LONGEST = "a" * 40


@given(st.text() | (st.dictionaries(st.text(), st.text()) | labels | nested_labels).map(json.dumps))
@example(
    json.dumps(
        {
            "type": LONGEST,
            "event": LONGEST,
            "subtype": LONGEST,
            "item": {"type": LONGEST},
            "step_update": {"step_type": LONGEST},
            "result": {"status": LONGEST},
        }
    )
)
def test_a_shape_never_carries_free_text(line: str) -> None:
    parts = warning_for(line).shape.split("/")
    assert len(parts) <= 6
    assert all(re.fullmatch(r"[A-Za-z0-9_.-]{1,40}", part) for part in parts)


@given(st.text().map(lambda text: "!" + text))
def test_plain_text_has_one_shape(line: str) -> None:
    assert warning_for(line).shape == "non_json"


@given(st.text(), st.integers())
def test_lines_of_one_type_share_a_shape(name: str, number: int) -> None:
    first = json.dumps({"type": "kind" + name, "value": number})
    second = json.dumps({"type": "kind" + name, "value": number + 1})
    assert warning_for(first).shape == warning_for(second).shape


@given(st.text())
def test_a_line_of_the_expected_shape_is_read(name: str) -> None:
    assert parse_line(json.dumps({"type": name}), _Line, _read) == (ToolCallEvent(name),)


BROKEN_OBJECTS = st.sampled_from(("{", "{}", '{"type": 1}', '{"type": null}', '{"type": "a"'))


@given(st.text().filter(lambda text: not text.lstrip().startswith("{")) | BROKEN_OBJECTS)
@example("")
@example("  \n")
def test_any_other_line_is_reported_unless_it_is_blank(text: str) -> None:
    events = parse_line(text, _Line, _read)
    assert events == ((warning_for(text),) if text.strip() else ())
