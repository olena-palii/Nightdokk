import logging
from datetime import datetime, timedelta
from pathlib import Path
from threading import Event
from uuid import UUID

from nightdokk.app.check_logs import check_log, write_check_log
from nightdokk.core.ports import ClockPort, VcsError
from nightdokk.core.pull_request_checks import (
    CheckOutcome,
    Judgement,
    PullRequestReading,
    PullRequestState,
    Verdict,
    failed_log,
    judge,
)
from nightdokk.core.pull_requests import IsStopped, RemoteError, Remotes
from nightdokk.features.request_checks.models import Published
from nightdokk.features.request_checks.ports import RequestChecksRepositoryPort

_logger = logging.getLogger(__name__)
_LOOK_SECONDS = 2
_TRY_AGAIN = timedelta(minutes=1)
_READ_WAITING = timedelta(seconds=30)
_READ_AGAIN = timedelta(minutes=5)


def _next_read(published: Published) -> datetime:
    if published.read_at is None or published.judgement is None or published.recheck:
        return published.published_at
    waits = published.judgement.verdict == Verdict.WAITING
    return published.read_at + (_READ_WAITING if waits else _READ_AGAIN)


class RequestChecks:
    def __init__(
        self,
        repository: RequestChecksRepositoryPort,
        remotes: Remotes,
        artifacts: Path,
        clock: ClockPort,
    ) -> None:
        self._read_at: dict[UUID, datetime] = {}
        self._repository, self._clock = repository, clock
        self._remotes, self._artifacts = remotes, artifacts

    def run(self, stopped: Event) -> None:
        while not stopped.wait(_LOOK_SECONDS):
            try:
                self.tick(stopped.is_set)
            except Exception:
                _logger.exception("The checks of the pull requests could not be looked at")

    def tick(self, is_stopped: IsStopped) -> None:
        listed = self._repository.published()
        runs = {published.run_id for published in listed}
        self._read_at = {run: at for run, at in self._read_at.items() if run in runs}
        for published in listed:
            if is_stopped():
                return
            now = self._clock.now()
            if max(_next_read(published), self._read_at.get(published.run_id, now)) <= now:
                self._read(published, is_stopped)

    def _read(self, published: Published, is_stopped: IsStopped) -> None:
        now = self._clock.now()
        try:
            if published.recheck is None:
                self._judge(published, is_stopped)
            else:
                self._check_again(published, is_stopped)
        except (RemoteError, VcsError) as exc:
            self._read_at[published.run_id] = now + _TRY_AGAIN
            if not is_stopped():
                self._repository.save_problem(published.run_id, exc)
        except Exception:
            self._read_at[published.run_id] = now + _TRY_AGAIN
            _logger.exception("The checks of run %s were not read", published.run_id)

    def _judge(self, published: Published, is_stopped: IsStopped) -> None:
        remote = self._remotes.repository(published.folder)
        github, number = self._remotes.github, published.number
        reading = github.read(remote, number, published.base, is_stopped)
        now = self._clock.now()
        judgement = judge(reading, published.commit, now - published.published_at)
        if judgement.verdict == Verdict.BROKEN and not published.was_rerun:
            self._repository.want_recheck(published, Judgement(verdict=Verdict.WAITING))
            return
        if judgement.verdict == Verdict.FAILED and judgement != published.judgement:
            self._save_log(published, reading, is_stopped)
        self._repository.save_judgement(published, judgement, now)

    def _check_again(self, published: Published, is_stopped: IsStopped) -> None:
        remote, github = self._remotes.repository(published.folder), self._remotes.github
        reading = github.read(remote, published.number, published.base, is_stopped)
        own_close = published.recheck == "reopening" and reading.state == PullRequestState.CLOSED
        if reading.state != PullRequestState.OPEN and not own_close:
            ended = judge(reading, published.commit, timedelta())
            self._repository.save_judgement(published, ended, self._clock.now())
            return
        if own_close or not github.rerun(remote, published.commit, is_stopped):
            if not own_close:
                if not self._repository.save_reopening(published):
                    return
                github.close(remote, published.number, is_stopped)
            github.reopen(remote, published.number, is_stopped)
        self._repository.save_started_again(published, self._clock.now())

    def _save_log(
        self, published: Published, reading: PullRequestReading, is_stopped: IsStopped
    ) -> None:
        remote, github = self._remotes.repository(published.folder), self._remotes.github
        failed = [check for check in reading.checks if check.outcome == CheckOutcome.FAILED]
        logs = [(check, github.log(remote, check.url or "", is_stopped)) for check in failed]
        path = check_log(self._artifacts, published.run_id, published.commit)
        write_check_log(path, (failed_log(logs),))


class RequestAnswers:
    def __init__(self, repository: RequestChecksRepositoryPort) -> None:
        self._repository = repository

    def continue_without_checks(self, run_id: UUID, commit: str) -> None:
        if not self._repository.continue_without_checks(run_id, commit):
            raise ValueError("The run does not ask about the checks of this commit any more")

    def check_again(self, run_id: UUID, commit: str) -> None:
        if not self._repository.check_again(run_id, commit):
            raise ValueError("The checks of this commit cannot be started again now")
