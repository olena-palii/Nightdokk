from datetime import UTC, datetime
from typing import Literal

from pydantic import AwareDatetime, BaseModel, Field, ValidationError

from nightdokk.core.models import LimitWindowKind
from nightdokk.core.provider_limits import LimitQuestion, LimitReading

_SIGNED_OUT = "Error: Please sign in"
_NOT_REPORTED = "contact your administrator for usage details"
_AGENTS_MODELS = "gemini-"
_KINDS: dict[str | None, LimitWindowKind] = {"5h": "5h", "weekly": "7d"}
_NOT_STARTED = datetime.fromtimestamp(0, UTC)


class _Bucket(BaseModel):
    id: str
    window: str | None = None
    remaining_fraction: float | None = Field(default=None, allow_inf_nan=False)
    reset_time: AwareDatetime | None = None


class _Group(BaseModel):
    description: str | None = None
    buckets: list[_Bucket] | None = None


class _Data(BaseModel):
    groups: list[_Group]


class _Command(BaseModel):
    name: Literal["usage"]
    data: _Data


class _Answer(BaseModel):
    status: Literal["SUCCESS"]
    command: _Command


def _reading(bucket: _Bucket) -> tuple[LimitReading, ...]:
    kind = _KINDS.get(bucket.window)
    left = bucket.remaining_fraction
    if kind is None or left is None or not bucket.id.startswith(_AGENTS_MODELS):
        return ()
    reset = None if bucket.reset_time == _NOT_STARTED else bucket.reset_time
    return (LimitReading(kind, min(max(left, 0.0), 1.0) * 100, reset),)


def _read_answer(line: str) -> tuple[LimitReading, ...] | None:
    if line.startswith(_SIGNED_OUT):
        return ()
    try:
        groups = _Answer.model_validate_json(line).command.data.groups
    except ValidationError:
        return None
    if not any(group.buckets for group in groups):
        if any(_NOT_REPORTED in (group.description or "").lower() for group in groups):
            return ()
        raise RuntimeError(f"Antigravity answered without any usage limits: {line.strip()}")
    return tuple(
        reading
        for group in groups
        for bucket in group.buckets or ()
        for reading in _reading(bucket)
    )


def antigravity_limit_question(binary: str) -> LimitQuestion:
    on_one_line = ("/bin/sh", "-c", "\"$0\" usage --json | tr -d '\\n'", binary)
    return LimitQuestion(on_one_line, (), _read_answer)
