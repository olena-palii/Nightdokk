import base64
import re
from typing import Annotated
from uuid import UUID

from pydantic import (
    BaseModel,
    BeforeValidator,
    ConfigDict,
    Field,
    PlainSerializer,
    WithJsonSchema,
)

PROTOCOL = 3
MAX_EXACT_INTEGER = 2**53 - 1
_ID = r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$"
_BASE64 = r"^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$"


def _read_id(value: object) -> object:
    if isinstance(value, str) and not re.fullmatch(_ID, value):
        raise ValueError("Not an id in small letters with hyphens")
    return value


def _read_content(value: object) -> object:
    if not isinstance(value, str):
        return value
    if not re.fullmatch(_BASE64, value):
        raise ValueError("Not Base64")
    return base64.b64decode(value)


def _write_content(value: bytes) -> str:
    return base64.b64encode(value).decode()


Id = Annotated[UUID, BeforeValidator(_read_id), WithJsonSchema({"type": "string", "pattern": _ID})]
Content = Annotated[
    bytes,
    BeforeValidator(_read_content),
    PlainSerializer(_write_content),
    WithJsonSchema({"type": "string", "pattern": _BASE64}),
]
Commit = Annotated[str, Field(pattern=r"^[0-9a-f]{40}$")]
Moment = Annotated[
    str, Field(pattern=r"^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]+)?Z$")
]
Count = Annotated[int, Field(ge=0, le=MAX_EXACT_INTEGER)]
ExitCode = Annotated[int, Field(ge=-MAX_EXACT_INTEGER, le=MAX_EXACT_INTEGER)]

Version = Annotated[int, Field(ge=PROTOCOL, le=PROTOCOL)]
Limit = Annotated[int, Field(ge=1, le=MAX_EXACT_INTEGER)]
PieceSize = Annotated[int, Field(ge=1, le=1024 * 1024)]


class Message(BaseModel):
    model_config = ConfigDict(frozen=True, strict=True, extra="forbid")
