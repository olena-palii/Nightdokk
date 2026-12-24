from collections.abc import Callable
from dataclasses import dataclass
from functools import partial
from pathlib import Path
from threading import Thread
from uuid import UUID

from nightdokk.adapters.sqlite.database import Database
from nightdokk.features.local_checks.service import (
    CheckHost,
    CheckRuntime,
    LocalChecks,
    StartGatePort,
    nightdokk_settings,
    read_check_log,
)
from nightdokk.features.local_checks.sqlite import SqliteCheckRepository


@dataclass(frozen=True)
class CheckWiring:
    host: CheckHost
    starts: StartGatePort
    image: str
    node_id: UUID
    home: Path


def _in_thread(job: Callable[[], None]) -> None:
    Thread(target=job, daemon=True).start()


def build(database: Database, wiring: CheckWiring) -> LocalChecks:
    runtime = CheckRuntime(wiring.host, wiring.starts, _in_thread)
    settings = nightdokk_settings(wiring.image, wiring.node_id)
    return LocalChecks(SqliteCheckRepository(database, wiring.home), runtime, settings)


def run_is_checked(database: Database, home: Path) -> Callable[[UUID], bool]:
    return SqliteCheckRepository(database, home).is_checked


def log_reader(artifacts: Path) -> Callable[[UUID, str], str | None]:
    return partial(read_check_log, artifacts)
