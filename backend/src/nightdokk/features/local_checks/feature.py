from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from uuid import UUID

from nightdokk.adapters.sqlite.database import Database
from nightdokk.features.local_checks.service import (
    CheckHost,
    CheckRuntime,
    LocalChecks,
    StartGatePort,
    nightdokk_settings,
)
from nightdokk.features.local_checks.sqlite import SqliteCheckRepository


@dataclass(frozen=True)
class CheckWiring:
    host: CheckHost
    starts: StartGatePort
    image: str
    node_id: UUID
    home: Path


def build(database: Database, wiring: CheckWiring) -> LocalChecks:
    runtime = CheckRuntime(wiring.host, wiring.starts, wiring.host.spawn)
    settings = nightdokk_settings(wiring.image, wiring.node_id)
    return LocalChecks(SqliteCheckRepository(database, wiring.home), runtime, settings)


def run_is_checked(database: Database, home: Path) -> Callable[[UUID], bool]:
    return SqliteCheckRepository(database, home).is_checked
