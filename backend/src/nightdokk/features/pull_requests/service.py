import logging
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime, timedelta
from pathlib import Path
from threading import Event
from uuid import UUID

from nightdokk.core.ports import ClockPort, VcsError
from nightdokk.core.pull_requests import (
    BranchPush,
    GitHubPort,
    GitHubRepository,
    IsStopped,
    NewPullRequest,
    PullRequest,
    PullRequestState,
    PushPort,
    RemoteError,
    RemoteProblem,
    body_from,
    github_repository,
    title_from,
)
from nightdokk.features.pull_requests.models import Publication
from nightdokk.features.pull_requests.ports import PullRequestRepositoryPort

_logger = logging.getLogger(__name__)
_LOOK_SECONDS = 2
_TRY_AGAIN = timedelta(minutes=1)
_ENDED = (PullRequestState.CLOSED, PullRequestState.MERGED)


type _Key = tuple[UUID, str, bool]


def _key(publication: Publication) -> _Key:
    return publication.run_id, publication.commit, publication.cancelled


@dataclass(frozen=True)
class Remotes:
    github: GitHubPort
    git: PushPort
    remote_url: Callable[[Path], str | None]


class PullRequests:
    def __init__(
        self, repository: PullRequestRepositoryPort, remotes: Remotes, clock: ClockPort
    ) -> None:
        self._repository = repository
        self._remotes = remotes
        self._clock = clock
        self._try_at: dict[_Key, datetime] = {}

    def add(self, run_id: UUID, commit: str) -> None:
        self._repository.add(run_id, commit)

    def run(self, stopped: Event) -> None:
        while not stopped.wait(_LOOK_SECONDS):
            try:
                self.tick(stopped.is_set)
            except Exception:
                _logger.exception("The pull requests could not be listed")

    def tick(self, is_stopped: IsStopped) -> None:
        unfinished = self._repository.unfinished()
        keys = {_key(publication) for publication in unfinished}
        self._try_at = {key: at for key, at in self._try_at.items() if key in keys}
        now = self._clock.now()
        for publication in unfinished:
            if is_stopped():
                return
            if self._try_at.get(_key(publication), now) <= now:
                self._carry_out(publication, is_stopped)

    def _carry_out(self, publication: Publication, is_stopped: IsStopped) -> None:
        self._try_at[_key(publication)] = self._clock.now() + _TRY_AGAIN
        try:
            self._publish(publication, is_stopped)
        except (RemoteError, VcsError) as exc:
            problem = exc.problem if isinstance(exc, RemoteError) else RemoteProblem.LOCAL_GIT
            if not is_stopped():
                self._repository.save_problem(publication.run_id, problem, str(exc))
        except Exception:
            _logger.exception("The pull request of run %s was not changed", publication.run_id)

    def _publish(self, publication: Publication, is_stopped: IsStopped) -> None:
        remote = github_repository(self._remotes.remote_url(publication.folder))
        if remote is None:
            raise RemoteError(RemoteProblem.NO_GITHUB, "The project has no address on GitHub")
        found = self._remotes.github.find(remote, publication.branch, is_stopped)
        if found is None and publication.url is not None:
            message = f"{publication.url} is not a pull request of {remote.owner}/{remote.name}"
            raise RemoteError(RemoteProblem.ELSEWHERE, message)
        if publication.cancelled and found is not None and found.state not in _ENDED:
            found = self._remotes.github.close(remote, found.number, is_stopped)
        if publication.cancelled or (found is not None and found.state in _ENDED):
            self._repository.save_ended(publication.run_id, found)
            return
        if not self._is_current(publication):
            return
        self._push(publication, remote, is_stopped)
        if found is None:
            if not self._is_current(publication):
                return
            found = self._open(publication, remote, is_stopped)
        self._repository.save_published(publication, found)

    def _is_current(self, publication: Publication) -> bool:
        return publication in self._repository.unfinished()

    def _push(
        self, publication: Publication, remote: GitHubRepository, is_stopped: IsStopped
    ) -> None:
        folder, branch, commit = publication.folder, publication.branch, publication.commit
        if not self._remotes.git.push(BranchPush(folder, remote.url, branch, commit), is_stopped):
            message = f"The branch {branch} on GitHub has a commit that the newest work lacks"
            raise RemoteError(RemoteProblem.BRANCH_MOVED, message)

    def _open(
        self, publication: Publication, remote: GitHubRepository, is_stopped: IsStopped
    ) -> PullRequest:
        subjects = self._remotes.git.new_subjects(publication.folder, publication.commit)
        new = NewPullRequest(
            publication.branch, publication.base, title_from(subjects), body_from(subjects)
        )
        return self._remotes.github.open(remote, new, is_stopped)
