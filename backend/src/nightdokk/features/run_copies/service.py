import logging
from datetime import datetime, timedelta
from pathlib import Path
from threading import Event
from uuid import UUID

from nightdokk.core.ports import ClockPort, VcsError
from nightdokk.core.pull_requests import (
    GitHubRepository,
    IsStopped,
    ProjectCopy,
    RemoteError,
    Remotes,
    github_repository,
)
from nightdokk.core.queue_holds import QueueHold
from nightdokk.features.run_copies.models import RunStart
from nightdokk.features.run_copies.ports import RunCopyRepositoryPort

_logger = logging.getLogger(__name__)
_LOOK_SECONDS = 1
_FETCH_AGAIN = timedelta(minutes=4)
_TOO_OLD = timedelta(minutes=10)
_TRY_AGAIN = timedelta(minutes=1)
_FETCHING = "The newest project is being fetched from GitHub"
_MOVED = (
    "The origin of the project is not on GitHub any more. Set it back, or cancel this run and "
    "start a new one"
)


class RunCopies:
    def __init__(
        self, remotes: Remotes, repository: RunCopyRepositoryPort, clock: ClockPort
    ) -> None:
        self._clock = clock
        self._remotes = remotes
        self._repository = repository
        self._problems: dict[UUID, tuple[str, datetime]] = {}

    def copy_for_run(self, run_id: UUID) -> Path | None:
        project_id = self._repository.project_of(run_id)
        return None if project_id is None else self._remotes.projects / str(project_id)

    def source(self, run_id: UUID) -> Path | QueueHold | None:
        start = next((each for each in self._repository.starts() if each.run_id == run_id), None)
        if start is None:
            return self.copy_for_run(run_id)
        fetched_at = start.fetched_at
        if self._repository_of(start) is None:
            return None if fetched_at is None else QueueHold(kind="github", message=_MOVED)
        if fetched_at is not None and self._clock.now() < fetched_at + _TOO_OLD:
            return self._remotes.projects / str(start.project_id)
        message, _ = self._problems.get(start.project_id, (_FETCHING, None))
        return QueueHold(kind="github", message=message)

    def run(self, stopped: Event) -> None:
        while not stopped.wait(_LOOK_SECONDS):
            try:
                self.tick(stopped.is_set)
            except Exception:
                _logger.exception("The copies of the projects could not be looked at")

    def tick(self, is_stopped: IsStopped) -> None:
        now = self._clock.now()
        fetched: set[UUID] = set()
        for start in self._repository.starts():
            if is_stopped():
                return
            project = start.project_id
            _, retry_at = self._problems.get(project, ("", now))
            is_new = start.fetched_at is not None and now < start.fetched_at + _FETCH_AGAIN
            if is_new or (project not in fetched and retry_at > now):
                continue
            if project in fetched or self._fetch(start, is_stopped):
                fetched.add(project)
                self._repository.save_fetched(start.run_id, self._clock.now())

    def _repository_of(self, start: RunStart) -> GitHubRepository | None:
        return github_repository(self._remotes.remote_url(start.owners_folder))

    def _fetch(self, start: RunStart, is_stopped: IsStopped) -> bool:
        remote = self._repository_of(start)
        if remote is None:
            return False
        try:
            self._remotes.github.find(remote, f"nightdokk/{start.run_id}", is_stopped)
            copy = ProjectCopy(
                self._remotes.projects / str(start.project_id), remote.url, start.base
            )
            self._remotes.copies.refresh(copy, is_stopped)
        except (RemoteError, VcsError, OSError) as exc:
            self._problems[start.project_id] = str(exc), self._clock.now() + _TRY_AGAIN
            return False
        self._problems.pop(start.project_id, None)
        return True
