import re
from collections.abc import Callable

from pydantic import BaseModel, TypeAdapter, ValidationError

from nightdokk.core.ports import ProviderEvent, WarningEvent

_VALUE = TypeAdapter(object)
_OBJECT = TypeAdapter(dict[str, object])
_TAG = re.compile(r"[A-Za-z0-9_.-]{1,40}")
_SHAPE_KEYS = ("type", "event", "subtype")
_NESTED_KEYS = (("item", "type"), ("step_update", "step_type"), ("result", "status"))
_JSON_TYPES: dict[type, str] = {
    list: "array",
    str: "string",
    int: "number",
    float: "number",
    bool: "boolean",
    type(None): "null",
}


def tag(value: object) -> str | None:
    return value if isinstance(value, str) and _TAG.fullmatch(value) else None


def _fields(value: object) -> dict[str, object]:
    try:
        return _OBJECT.validate_python(value)
    except ValidationError:
        return {}


def _shape(line: str) -> str:
    try:
        value = _VALUE.validate_json(line)
    except ValidationError:
        return "non_json"
    if json_type := _JSON_TYPES.get(type(value)):
        return json_type
    fields = _fields(value)
    parts = [tag(fields.get(key)) for key in _SHAPE_KEYS]
    parts += [tag(_fields(fields.get(outer)).get(inner)) for outer, inner in _NESTED_KEYS]
    return "/".join(part for part in parts if part) or "object_without_type"


def warning_for(line: str, detail: str = "") -> WarningEvent:
    shape = _shape(line.strip())
    return WarningEvent(f"{shape} {detail}" if detail else shape)


def parse_line[Line: BaseModel](
    line: str, model: type[Line], read: Callable[[str, Line], tuple[ProviderEvent, ...]]
) -> tuple[ProviderEvent, ...]:
    if not line.strip():
        return ()
    try:
        event = model.model_validate_json(line, strict=True)
    except ValidationError:
        return (warning_for(line),)
    return read(line, event)
