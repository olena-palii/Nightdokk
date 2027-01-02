import json
from datetime import UTC, datetime
from typing import Literal

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, JsonValue, ValidationError

from nightdokk.core.models import LimitWindowKind
from nightdokk.core.provider_limits import LimitQuestion, LimitReading

_SIGNED_OUT = "Error: Please sign in"
_NOT_REPORTED = "contact your administrator for usage details"
_NOT_STARTED = datetime.fromtimestamp(0, UTC)


class _Strict(BaseModel):
    model_config = ConfigDict(strict=True)


class _Name(_Strict):
    id: str


class _Bucket(_Strict):
    remaining_fraction: float = Field(ge=0, le=1)
    reset_time: AwareDatetime | None = None


class _FiveHours(_Bucket):
    window: Literal["5h"]


class _Week(_Bucket):
    window: Literal["weekly"]


_AGENTS_BUCKETS: dict[str, tuple[LimitWindowKind, type[_Bucket]]] = {
    "gemini-5h": ("5h", _FiveHours),
    "gemini-weekly": ("7d", _Week),
}


class _Group(_Strict):
    description: str | None = None
    buckets: list[dict[str, JsonValue]] | None = None


class _Data(_Strict):
    groups: list[_Group]


class _Command(_Strict):
    name: Literal["usage"]
    data: _Data


class _Answer(_Strict):
    status: Literal["SUCCESS"]
    command: _Command


def _reading(bucket: dict[str, JsonValue]) -> tuple[LimitReading, ...]:
    text = json.dumps(bucket)
    name = _Name.model_validate_json(text).id
    if name not in _AGENTS_BUCKETS or bucket.get("disabled") is True:
        return ()
    kind, shape = _AGENTS_BUCKETS[name]
    found = shape.model_validate_json(text)
    reset = None if found.reset_time == _NOT_STARTED else found.reset_time
    return (LimitReading(kind, found.remaining_fraction * 100, reset),)


def _read_answer(line: str) -> tuple[LimitReading, ...] | None:
    if line.startswith(_SIGNED_OUT):
        return ()
    try:
        groups = _Answer.model_validate_json(line).command.data.groups
        buckets = [bucket for group in groups for bucket in group.buckets or ()]
        readings = tuple(reading for bucket in buckets for reading in _reading(bucket))
    except ValidationError:
        return None
    if not buckets and not any(
        _NOT_REPORTED in (group.description or "").lower() for group in groups
    ):
        raise RuntimeError(f"Antigravity answered without any usage limits: {line.strip()}")
    return readings


def antigravity_limit_question(binary: str) -> LimitQuestion:
    on_one_line = ("/bin/sh", "-c", "\"$0\" usage --json | tr -d '\\n'", binary)
    return LimitQuestion(on_one_line, (), _read_answer)
