import json
from typing import get_args

from pydantic.json_schema import JsonSchemaMode, models_json_schema

from nightdokk.executor.fields import Message
from nightdokk.executor.messages import (
    MAX_LINE_BYTES,
    METHODS,
    FromExecutor,
    Method,
    ToExecutor,
)

_TO_EXECUTOR: tuple[type[Message], ...] = get_args(ToExecutor.__value__)
_FROM_EXECUTOR: tuple[type[Message], ...] = get_args(FromExecutor.__value__)
_MODE: JsonSchemaMode = "validation"


def _ref(model: type[Message]) -> dict[str, str]:
    return {"$ref": f"#/$defs/{model.__name__}"}


def _object(properties: dict[str, dict[str, object]]) -> dict[str, object]:
    return {
        "type": "object",
        "properties": properties,
        "required": list(properties),
        "additionalProperties": False,
    }


def _method(method: Method[Message, Message]) -> dict[str, object]:
    described = {} if method.sends is None else {"description": f"Sends lines. {method.sends}"}
    parts = {"params": method.params, "result": method.result, "line": method.line}
    refs: dict[str, dict[str, object]] = {
        name: {**_ref(model)} for name, model in parts.items() if model is not None
    }
    return {**_object(refs), **described}


def message_schema() -> dict[str, object]:
    of_methods = [
        model for each in METHODS for model in (each.params, each.result, each.line) if model
    ]
    models = dict.fromkeys([*_TO_EXECUTOR, *_FROM_EXECUTOR, *of_methods])
    _, found = models_json_schema([(model, _MODE) for model in models])
    definitions: dict[str, object] = {
        **found["$defs"],
        "ToExecutor": {"anyOf": [_ref(model) for model in _TO_EXECUTOR]},
        "FromExecutor": {"anyOf": [_ref(model) for model in _FROM_EXECUTOR]},
        "Methods": _object({method.name: _method(method) for method in METHODS}),
    }
    return {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "title": "Messages between the server and an executor, one JSON object per line",
        "max_line_bytes": MAX_LINE_BYTES,
        "anyOf": [{"$ref": "#/$defs/ToExecutor"}, {"$ref": "#/$defs/FromExecutor"}],
        "$defs": dict(sorted(definitions.items())),
    }


if __name__ == "__main__":
    print(json.dumps(message_schema()))
