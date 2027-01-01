import json
import os
import subprocess
import sys
from pathlib import Path
from typing import Any, get_args

import pytest
from pydantic import TypeAdapter, ValidationError, create_model

from nightdokk.core.pull_requests import RemoteProblem
from nightdokk.executor import fields, messages

_EXAMPLES: list[dict[str, Any]] = json.loads(
    (Path(__file__).parent / "fixtures" / "executor_messages.json").read_text(encoding="utf-8")
)


@pytest.mark.parametrize("example", _EXAMPLES, ids=[each["name"] for each in _EXAMPLES])
def test_python_answers_each_example_as_written(example: dict[str, Any]) -> None:
    adapter: TypeAdapter[object] = TypeAdapter(getattr(messages, example["message"]))
    text = json.dumps(example["value"])
    if example["breaks"]:
        with pytest.raises(ValidationError):
            adapter.validate_json(text)
        return
    assert adapter.dump_python(adapter.validate_json(text), mode="json") == example["value"]


def test_every_problem_of_github_can_be_sent() -> None:
    assert set(get_args(messages.RemoteProblem.__value__)) == {each.value for each in RemoteProblem}


def test_the_schema_is_the_same_in_every_process() -> None:
    def generated(seed: str) -> bytes:
        command = [sys.executable, "-m", "nightdokk.executor.schema"]
        environment = {**os.environ, "PYTHONHASHSEED": seed}
        return subprocess.run(command, env=environment, capture_output=True, check=True).stdout

    first = generated("1")
    assert b'"Methods"' in first
    assert first == generated("2")


def _rules(named: object) -> list[object]:
    field: tuple[Any, Any] = (named, ...)
    return create_model("Named", value=field).model_fields["value"].metadata


def test_each_rule_for_a_value_is_a_named_type_that_zod_knows_too() -> None:
    names = ("Id", "Content", "Commit", "Count", "ExitCode", "Version", "PieceSize")
    known = [[], *(_rules(getattr(fields, name)) for name in names)]
    models = [
        each
        for each in vars(messages).values()
        if isinstance(each, type) and issubclass(each, fields.Message)
    ]
    assert messages.FileRequest in models
    hidden = [
        f"{model.__name__}.{name}"
        for model in models
        for name, field in model.model_fields.items()
        if field.metadata not in known
    ]
    with_validators = [
        model.__name__
        for model in models
        for kind in ("field_validators", "model_validators", "validators", "root_validators")
        if getattr(model.__pydantic_decorators__, kind)
    ]
    assert (hidden, with_validators) == ([], [])
