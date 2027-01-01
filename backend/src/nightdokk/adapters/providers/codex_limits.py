import json
from typing import Annotated

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, ValidationError

from nightdokk.core.models import LimitWindowKind
from nightdokk.core.provider_limits import LimitQuestion, LimitReading

_REQUEST_ID = 1
_SIGN_IN_NEEDED = "authentication required to read rate limits"
_CLIENT = {"name": "nightdokk", "title": "Nightdokk", "version": "0"}
_INPUT = (
    {"method": "initialize", "id": 0, "params": {"clientInfo": _CLIENT}},
    {"method": "initialized"},
    {"method": "account/rateLimits/read", "id": _REQUEST_ID},
)
_AGENTS_LIMIT = "codex"
_KINDS: dict[int | None, LimitWindowKind] = {5 * 60: "5h", 7 * 24 * 60: "7d"}


_Seconds = Annotated[AwareDatetime, Field(strict=False)]


class _Strict(BaseModel):
    model_config = ConfigDict(strict=True)


class _Window(_Strict):
    used: float = Field(alias="usedPercent", ge=0, allow_inf_nan=False)
    resets_at: _Seconds | None = Field(default=None, alias="resetsAt")
    minutes: int | None = Field(default=None, alias="windowDurationMins")


class _Limit(_Strict):
    limit_id: str | None = Field(default=None, alias="limitId")
    primary: _Window | None = None
    secondary: _Window | None = None


class _Limits(_Strict):
    main: _Limit | None = Field(default=None, alias="rateLimits")
    by_id: dict[str, _Limit | None] | None = Field(default=None, alias="rateLimitsByLimitId")


class _Failure(_Strict):
    message: str


class _Reply(_Strict):
    id: int
    result: _Limits | None = None
    error: _Failure | None = None


def _reading(window: _Window | None) -> tuple[LimitReading, ...]:
    if window is None:
        return ()
    kind = _KINDS.get(window.minutes)
    if kind is None:
        return ()
    return (LimitReading(kind, max(0.0, 100 - window.used), window.resets_at),)


def _agents_limit(limits: _Limits) -> _Limit | None:
    named = (limits.by_id or {}).get(_AGENTS_LIMIT)
    if named is not None:
        return named
    main = limits.main
    return main if main is not None and main.limit_id in (None, _AGENTS_LIMIT) else None


def _read_answer(line: str) -> tuple[LimitReading, ...] | None:
    try:
        reply = _Reply.model_validate_json(line)
    except ValidationError:
        return None
    if reply.id != _REQUEST_ID or (reply.result is None and reply.error is None):
        return None
    if reply.error is not None and not reply.error.message.endswith(_SIGN_IN_NEEDED):
        raise RuntimeError(f"Codex could not read its usage limits: {reply.error.message}")
    limit = None if reply.result is None else _agents_limit(reply.result)
    if limit is None:
        return ()
    return (*_reading(limit.primary), *_reading(limit.secondary))


def codex_limit_question(binary: str) -> LimitQuestion:
    return LimitQuestion((binary, "app-server"), tuple(map(json.dumps, _INPUT)), _read_answer)
