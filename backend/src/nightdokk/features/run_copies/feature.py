from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from uuid import UUID

from nightdokk.adapters.sqlite.database import Database
from nightdokk.core.ports import ClockPort
from nightdokk.core.pull_requests import Remotes
from nightdokk.core.queue_holds import QueueHold
from nightdokk.features.run_copies.service import RunCopies
from nightdokk.features.run_copies.sqlite import SqliteRunCopyRepository


@dataclass(frozen=True)
class CopiesForRuns:
    copy_for_run: Callable[[UUID], Path | None] = lambda _: None
    source: Callable[[UUID], Path | QueueHold | None] = lambda _: None
    beside: tuple[RunCopies, ...] = ()


def build(database: Database, remotes: Remotes | None, clock: ClockPort) -> CopiesForRuns:
    if remotes is None:
        return CopiesForRuns()
    copies = RunCopies(remotes, SqliteRunCopyRepository(database), clock)
    return CopiesForRuns(copies.copy_for_run, copies.source, (copies,))
