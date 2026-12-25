import json
import re

from hypothesis import given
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


@given(st.text() | (st.dictionaries(st.text(), st.text()) | labels).map(json.dumps))
def test_a_shape_never_carries_free_text(line: str) -> None:
    assert re.fullmatch(r"[A-Za-z0-9_./-]{1,204}", warning_for(line).shape)


@given(st.text().map(lambda text: "!" + text))
def test_plain_text_has_one_shape(line: str) -> None:
    assert warning_for(line).shape == "non_json"


@given(st.text(), st.integers())
def test_lines_of_one_type_share_a_shape(name: str, number: int) -> None:
    first = json.dumps({"type": "kind" + name, "value": number})
    second = json.dumps({"type": "kind" + name, "value": number + 1})
    assert warning_for(first).shape == warning_for(second).shape


@given(st.text() | st.fixed_dictionaries({"type": st.text()}).map(json.dumps))
def test_every_line_that_is_not_blank_is_read_or_reported(text: str) -> None:
    events = parse_line(text, _Line, _read)
    if not text.strip():
        assert events == ()
    else:
        assert events[0] == warning_for(text) or isinstance(events[0], ToolCallEvent)
