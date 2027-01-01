import logging
from dataclasses import replace
from datetime import datetime, timedelta
from pathlib import Path
from uuid import UUID

from nightdokk.app.check_logs import check_log, write_check_log
from nightdokk.app.repeated_looks import RepeatedLooks
from nightdokk.core.ports import ClockPort, VcsError
from nightdokk.core.pull_request_checks import (
    CheckOutcome,
    Judgement,
    PullRequestReading,
    PullRequestState,
    Verdict,
    Wait,
    failed_log,
    judge,
    judge_wait,
)
from nightdokk.core.pull_requests import (
    IsStopped,
    ProjectCopy,
    RemoteError,
    Remotes,
    repository_of,
)
from nightdokk.features.request_checks.models import Published
from nightdokk.features.request_checks.ports import RequestChecksRepositoryPort

_logger = logging.getLogger(__name__)
_TRY_AGAIN = timedelta(minutes=1)
_READ_WAITING = timedelta(seconds=30)
_READ_AGAIN = timedelta(minutes=5)


def _next_read(published: Published) -> datetime:
    if published.read_at is None or published.judgement is None or published.recheck:
        return published.waiting_since
    if published.fixes_conflict and published.judgement.conflict:
        return published.waiting_since
    waits = published.judgement.verdict == Verdict.WAITING
    return published.read_at + (_READ_WAITING if waits else _READ_AGAIN)


class RequestChecks(RepeatedLooks[Published]):
    at_what = "the checks of the pull requests"

    def __init__(
        self,
        repository: RequestChecksRepositoryPort,
        remotes: Remotes,
        artifacts: Path,
        clock: ClockPort,
    ) -> None:
        super().__init__(clock)
        self._repository = repository
        self._remotes, self._artifacts = remotes, artifacts

    def _listed(self) -> list[Published]:
        return self._repository.published()

    def _key(self, each: Published) -> UUID:
        return each.run_id

    def _is_due(self, each: Published, now: datetime) -> bool:
        return _next_read(each) <= now

    def _look(self, each: Published, is_stopped: IsStopped) -> None:
        now = self._clock.now()
        try:
            if each.recheck is None:
                self._judge(each, is_stopped)
            else:
                self._check_again(each, is_stopped)
        except (RemoteError, VcsError) as exc:
            self._not_before[each.run_id] = now + _TRY_AGAIN
            if not is_stopped():
                self._repository.save_problem(each.run_id, each.commit, exc)
        except Exception:
            self._not_before[each.run_id] = now + _TRY_AGAIN
            _logger.exception("The checks of run %s were not read", each.run_id)

    def _judge(self, published: Published, is_stopped: IsStopped) -> None:
        remote = repository_of(published.url)
        github, number = self._remotes.github, published.number
        reading = github.read(remote, number, is_stopped)
        now = self._clock.now()
        wait = Wait(published.commit, published.waiting_since, published.judgement)
        judgement, since = judge_wait(reading, wait, now)
        if judgement.verdict == Verdict.BROKEN and not published.was_rerun:
            self._repository.want_recheck(published, Judgement(verdict=Verdict.WAITING))
            return
        is_new = published.judgement is None or not published.judgement.conflict
        if judgement.conflict and (is_new or published.fixes_conflict):
            copy = ProjectCopy(published.folder, remote.url, published.base)
            self._remotes.copies.refresh(copy, is_stopped)
            self._repository.save_base_fetched(published.run_id)
        if judgement.verdict == Verdict.FAILED and judgement != published.judgement:
            self._save_log(published, reading, is_stopped)
        judged = replace(published, judgement=judgement, waiting_since=since, read_at=now)
        self._repository.save_judgement(judged)

    def _check_again(self, published: Published, is_stopped: IsStopped) -> None:
        remote, github = repository_of(published.url), self._remotes.github
        reading = github.read(remote, published.number, is_stopped)
        own_close = published.recheck == "reopening" and reading.state == PullRequestState.CLOSED
        if reading.state != PullRequestState.OPEN and not own_close:
            ended = judge(reading, published.commit, timedelta())
            now = self._clock.now()
            self._repository.save_judgement(replace(published, judgement=ended, read_at=now))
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
        remote, github = repository_of(published.url), self._remotes.github
        failed = [check for check in reading.checks if check.outcome == CheckOutcome.FAILED]
        logs = [(check, github.log(remote, check.url or "", is_stopped)) for check in failed]
        path = check_log(self._artifacts, published.run_id, published.commit)
        write_check_log(path, (failed_log(logs),))
