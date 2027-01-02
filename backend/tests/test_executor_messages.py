import json
import os
import subprocess
import sys
from pathlib import Path
from typing import Annotated, Any, Literal, TypeAliasType, get_args, get_origin

import pytest
from pydantic import AfterValidator, Field, TypeAdapter, ValidationError, create_model

from nightdokk.core.pull_requests import RemoteProblem
from nightdokk.executor import code_messages, fields, git_messages, github_messages, messages

_MODELS = {**vars(code_messages), **vars(git_messages), **vars(github_messages), **vars(messages)}
_EXAMPLES: list[dict[str, Any]] = json.loads(
    (Path(__file__).parent / "fixtures" / "executor_messages.json").read_text(encoding="utf-8")
)


@pytest.mark.parametrize("example", _EXAMPLES, ids=[each["name"] for each in _EXAMPLES])
def test_python_answers_each_example_as_written(example: dict[str, Any]) -> None:
    adapter: TypeAdapter[object] = TypeAdapter(_MODELS[example["message"]])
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


_NAMES = ("Id", "Content", "Commit", "Count", "ExitCode", "Version", "Limit", "PieceSize", "Moment")
_NAMED = tuple(getattr(fields, name) for name in _NAMES)


def _rules(named: object) -> list[object]:
    field: tuple[Any, Any] = (named, ...)
    return create_model("Named", value=field).model_fields["value"].metadata


def _is_hidden(annotation: Any) -> bool:
    if isinstance(annotation, TypeAliasType):
        return _is_hidden(annotation.__value__)
    inside = get_args(annotation)
    if get_origin(annotation) is Literal:
        return not all(isinstance(each, str) for each in inside)
    if get_origin(annotation) is Annotated:
        return inside[1:] not in [get_args(named)[1:] for named in _NAMED]
    return any(_is_hidden(each) for each in inside)


def _hidden_rules(model: type[fields.Message]) -> list[str]:
    known = [[], *(_rules(named) for named in _NAMED)]
    decorators = model.__pydantic_decorators__
    validators = (
        decorators.field_validators,
        decorators.model_validators,
        decorators.validators,
        decorators.root_validators,
    )
    hidden = [
        f"{model.__name__}.{name}"
        for name, field in model.model_fields.items()
        if field.metadata not in known or _is_hidden(field.annotation)
    ]
    return [*hidden, *(f"{model.__name__}: a validator" for found in validators if found)]


def test_each_rule_for_a_value_is_a_named_type_that_zod_knows_too() -> None:
    models = [
        each
        for each in _MODELS.values()
        if isinstance(each, type) and issubclass(each, fields.Message)
    ]
    assert {messages.FileRequest, github_messages.Said, git_messages.Worktree} <= set(models)
    assert [hidden for model in models for hidden in _hidden_rules(model)] == []


class _Planted(fields.Message):
    limited: fields.Content = Field(max_length=1)
    perhaps: Annotated[fields.Content, Field(max_length=1)] | None
    several: tuple[Annotated[fields.Content, Field(max_length=1)], ...]
    checked: Annotated[str, AfterValidator(str.strip)] | None
    numbered: Literal[1, 2]
    allowed: tuple[fields.Content, ...] | None


def test_a_rule_that_zod_would_not_know_is_noticed() -> None:
    names = ("limited", "perhaps", "several", "checked", "numbered")
    assert _hidden_rules(_Planted) == [f"_Planted.{name}" for name in names]
