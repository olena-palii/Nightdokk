import json
from typing import Literal

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, ValidationError

from nightdokk.core.models import LimitWindowKind
from nightdokk.core.provider_limits import LimitQuestion, LimitReading

_REQUEST_ID = "nightdokk-limits"
_REQUEST = {
    "type": "control_request",
    "request_id": _REQUEST_ID,
    "request": {"subtype": "get_usage"},
}
_OPTIONS = (
    "--print",
    "--input-format",
    "stream-json",
    "--output-format",
    "stream-json",
    "--verbose",
    "--no-session-persistence",
    "--strict-mcp-config",
    "--setting-sources",
    "",
)


class _Strict(BaseModel):
    model_config = ConfigDict(strict=True)


class _Window(_Strict):
    utilization: float | None = Field(default=None, ge=0, allow_inf_nan=False)
    resets_at: AwareDatetime | None = None


class _Windows(_Strict):
    five_hour: _Window | None = None
    seven_day: _Window | None = None


class _Usage(_Strict):
    rate_limits_available: bool
    rate_limits: _Windows | None = None


class _Reply(_Strict):
    subtype: str
    request_id: str
    response: _Usage | None = None


class _Answer(_Strict):
    type: Literal["control_response"]
    response: _Reply


def _reading(kind: LimitWindowKind, window: _Window | None) -> tuple[LimitReading, ...]:
    if window is None or window.utilization is None:
        return ()
    return (LimitReading(kind, max(0.0, 100 - window.utilization), window.resets_at),)


def _read_answer(line: str) -> tuple[LimitReading, ...] | None:
    try:
        reply = _Answer.model_validate_json(line).response
    except ValidationError:
        return None
    if reply.request_id != _REQUEST_ID:
        return None
    usage = reply.response
    if usage is not None and not usage.rate_limits_available:
        return ()
    if usage is None or usage.rate_limits is None:
        raise RuntimeError(f"Claude could not read its usage limits: {line.strip()}")
    windows = usage.rate_limits
    return (*_reading("5h", windows.five_hour), *_reading("7d", windows.seven_day))


def claude_limit_question(binary: str) -> LimitQuestion:
    return LimitQuestion((binary, *_OPTIONS), (json.dumps(_REQUEST),), _read_answer)
