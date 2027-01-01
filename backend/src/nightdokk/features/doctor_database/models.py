from dataclasses import dataclass
from typing import Literal

from pydantic import BaseModel, ConfigDict


class Passed(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    name: str
    status: Literal["ok"] = "ok"
    message: str


class Problem(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    name: str
    status: Literal["warn", "fail"]
    message: str
    fix: str


type Check = Passed | Problem


@dataclass(frozen=True)
class MissingDatabase:
    pass


@dataclass(frozen=True)
class BusyDatabase:
    pass


@dataclass(frozen=True)
class UnusableDatabase:
    reason: str


@dataclass(frozen=True)
class OutdatedDatabase:
    pending: tuple[str, ...]


@dataclass(frozen=True)
class NewerDatabase:
    unknown: tuple[str, ...]


@dataclass(frozen=True)
class CurrentDatabase:
    auto_backup: bool
    in_use: bool
    backup_failure: str | None


type DatabaseState = (
    MissingDatabase
    | BusyDatabase
    | UnusableDatabase
    | OutdatedDatabase
    | NewerDatabase
    | CurrentDatabase
)
