from collections.abc import Mapping
from typing import Protocol

from nightdokk.adapters.sqlite.database import Database
from nightdokk.core.ports import ClockPort
from nightdokk.core.pull_requests import Remotes
from nightdokk.core.request_comments import RunCommentsPort
from nightdokk.core.secret_search import SecretSearchPort
from nightdokk.core.session_files import SessionFilesPort
from nightdokk.features.request_comments.service import AgentAnswers, RequestComments
from nightdokk.features.request_comments.sqlite import (
    SqliteRequestCommentsRepository,
    SqliteRunComments,
)


class CommentsHost(Protocol):
    @property
    def files(self) -> SessionFilesPort: ...

    @property
    def clock(self) -> ClockPort: ...


class CommentsRuntime(Protocol):
    @property
    def remotes(self) -> Remotes | None: ...

    @property
    def secrets(self) -> SecretSearchPort | None: ...


def of_runs(database: Database) -> RunCommentsPort:
    return SqliteRunComments(database)


def build(
    database: Database,
    runtime: CommentsRuntime,
    host: CommentsHost,
    environment: Mapping[str, str],
) -> tuple[RequestComments, ...]:
    if runtime.remotes is None:
        return ()
    repository = SqliteRequestCommentsRepository(database)
    answers = AgentAnswers(host.files, runtime.secrets, environment)
    return (RequestComments(repository, answers, runtime.remotes, host.clock),)
