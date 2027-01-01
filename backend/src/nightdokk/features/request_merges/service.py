import logging
from datetime import timedelta
from uuid import UUID

from nightdokk.app.repeated_looks import RepeatedLooks
from nightdokk.core.ports import ClockPort
from nightdokk.core.pull_request_checks import PullRequestState
from nightdokk.core.pull_requests import (
    GitHubPort,
    IsStopped,
    RemoteError,
    RemoteProblem,
    repository_of,
)
from nightdokk.core.request_merges import MergeStep, merge_step, why_not_merged
from nightdokk.features.request_merges.models import Approval
from nightdokk.features.request_merges.ports import RequestMergesRepositoryPort

_logger = logging.getLogger(__name__)
_ASK_AGAIN = timedelta(seconds=10)
_TRY_AGAIN = timedelta(minutes=1)
_WAITS_FOR_GITHUB = (RemoteProblem.UNREACHABLE, RemoteProblem.SIGNED_OUT)


class RequestMerges(RepeatedLooks[Approval]):
    at_what = "the approved pull requests"

    def __init__(
        self, repository: RequestMergesRepositoryPort, github: GitHubPort, clock: ClockPort
    ) -> None:
        super().__init__(clock)
        self._repository, self._github = repository, github

    def _listed(self) -> list[Approval]:
        return self._repository.approvals()

    def _key(self, each: Approval) -> tuple[UUID, str]:
        return each.run_id, each.commit

    def _look(self, each: Approval, is_stopped: IsStopped) -> None:
        self._not_before[self._key(each)] = self._clock.now() + _ASK_AGAIN
        try:
            self._merge(each, is_stopped)
        except RemoteError as exc:
            self._not_before[self._key(each)] = self._clock.now() + _TRY_AGAIN
            if is_stopped():
                return
            if exc.problem in _WAITS_FOR_GITHUB:
                self._repository.save_waiting(each.run_id, str(exc))
            else:
                self._repository.save_refused(each, str(exc))
        except Exception:
            self._not_before[self._key(each)] = self._clock.now() + _TRY_AGAIN
            _logger.exception("The pull request of run %s was not merged", each.run_id)

    def _merge(self, approval: Approval, is_stopped: IsStopped) -> None:
        remote, number = repository_of(approval.url), approval.number
        reading = self._github.read(remote, number, is_stopped)
        if reading.state != PullRequestState.OPEN:
            self._repository.save_ended(approval, reading)
            return
        waited = self._clock.now() - approval.waiting_since
        step = merge_step(reading, approval.commit, waited, without_checks=approval.without_checks)
        if step == MergeStep.LOOK_AGAIN:
            self._repository.end(approval, why_not_merged(reading, approval.commit))
        if step != MergeStep.MERGE or not self._repository.save_sending(approval):
            self._repository.save_not_sent(approval)
            return
        title = f"{reading.title} (#{number})"
        merged_as = self._github.merge(remote, number, (approval.commit, title), is_stopped)
        self._repository.save_merged(approval, merged_as)
