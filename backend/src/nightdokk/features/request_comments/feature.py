from collections.abc import Mapping
from pathlib import Path
from typing import Protocol

from nightdokk.adapters.sqlite.database import Database
from nightdokk.core.ports import ClockPort
from nightdokk.core.pull_requests import Remotes
from nightdokk.core.request_comments import RunCommentsPort
from nightdokk.core.secret_search import SecretSearchPort
from nightdokk.features.request_comments.service import AgentAnswers, RequestComments
from nightdokk.features.request_comments.sqlite import (
    SqliteRequestCommentsRepository,
    SqliteRunComments,
)


class AgentFiles(Protocol):
    @property
    def artifacts(self) -> Path: ...


class CommentsRuntime(Protocol):
    @property
    def remotes(self) -> Remotes | None: ...

    @property
    def storage(self) -> AgentFiles: ...

    @property
    def secrets(self) -> SecretSearchPort | None: ...


def of_runs(database: Database) -> RunCommentsPort:
    return SqliteRunComments(database)


def build(
    database: Database,
    runtime: CommentsRuntime,
    clock: ClockPort,
    environment: Mapping[str, str],
) -> tuple[RequestComments, ...]:
    if runtime.remotes is None:
        return ()
    repository = SqliteRequestCommentsRepository(database, runtime.remotes.projects)
    answers = AgentAnswers(runtime.storage.artifacts, runtime.secrets, environment)
    return (RequestComments(repository, answers, runtime.remotes, clock),)
