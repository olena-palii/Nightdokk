import logging
from datetime import timedelta
from pathlib import Path
from uuid import UUID

from nightdokk.app.repeated_looks import RepeatedLooks
from nightdokk.core.ports import ClockPort, VcsError
from nightdokk.core.pull_request_checks import (
    PullRequestState,
)
from nightdokk.core.pull_requests import (
    BaseCopy,
    BranchPush,
    GitHubRepository,
    IsStopped,
    NewPullRequest,
    PullRequest,
    RemoteError,
    RemoteProblem,
    Remotes,
    body_from,
    title_from,
)
from nightdokk.core.request_comments import RunCommentsPort, comments_remark
from nightdokk.core.run_pull_requests import PullRequestFacts, conflict_remark
from nightdokk.features.pull_requests.models import Publication, SavedRequest
from nightdokk.features.pull_requests.ports import PullRequestRepositoryPort

_logger = logging.getLogger(__name__)
_TRY_AGAIN = timedelta(minutes=1)
_ENDED = (PullRequestState.CLOSED, PullRequestState.MERGED)


def _has_conflict(saved: SavedRequest) -> bool:
    return saved.judgement is not None and saved.judgement.conflict


class PullRequests(RepeatedLooks[Publication]):
    at_what = "the pull requests"

    def __init__(
        self,
        repository: PullRequestRepositoryPort,
        remotes: Remotes,
        clock: ClockPort,
        comments: RunCommentsPort,
    ) -> None:
        super().__init__(clock)
        self._repository = repository
        self._remotes, self._comments = remotes, comments

    def facts(self, run_id: UUID, head: str | None) -> PullRequestFacts | None:
        saved = self._repository.request_of(run_id)
        if saved is None:
            return None
        has_work = saved.wanted is not None
        if head is not None and not has_work:
            has_work = self._remotes.git.has_work(saved.folder, head, saved.base)
        state = PullRequestState(saved.state) if saved.state in PullRequestState else None
        return PullRequestFacts(
            state,
            saved.wanted,
            has_work,
            has_conflict=head == saved.wanted and _has_conflict(saved),
            may_fix_conflict=saved.may_fix_conflict,
            is_merging=saved.is_merging,
            has_comments=self._comments.has_open(run_id),
        )

    def remarks(self, run_id: UUID, artifacts: Path) -> list[str]:
        saved = self._repository.request_of(run_id)
        told = self._comments.tell(run_id)
        comments = [comments_remark(told)] if told else []
        if saved is None or saved.wanted is None or not _has_conflict(saved):
            return comments
        name = f"newest-base-{saved.wanted[:12]}.bundle"
        copy = BaseCopy(saved.folder, saved.base, saved.wanted)
        is_new = self._remotes.copies.newest_base(copy, artifacts / name)
        bundle = f"/artifacts/{name}" if is_new else None
        return [conflict_remark(saved.base, bundle), *comments]

    def sent_back(self, run_id: UUID) -> None:
        self._comments.sent(run_id)

        self._repository.forget_conflict_fix(run_id)
        self._repository.drop_approval(run_id)

    def stop_merge(self, run_id: UUID) -> None:
        self._repository.stop_merge(run_id)

    def add(self, run_id: UUID, commit: str) -> None:
        self._repository.add(run_id, commit)

    def _listed(self) -> list[Publication]:
        return self._repository.unfinished()

    def _key(self, each: Publication) -> tuple[UUID, str, bool]:
        return each.run_id, each.commit, each.cancelled

    def _look(self, each: Publication, is_stopped: IsStopped) -> None:
        self._not_before[self._key(each)] = self._clock.now() + _TRY_AGAIN
        try:
            self._publish(each, is_stopped)
        except (RemoteError, VcsError) as exc:
            if not is_stopped():
                self._repository.save_problem(each.run_id, each.commit, exc)
        except Exception:
            _logger.exception("The pull request of run %s was not changed", each.run_id)

    def _publish(self, publication: Publication, is_stopped: IsStopped) -> None:
        remote = self._remotes.repository(publication.folder)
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
        self._repository.save_published(publication, found, self._clock.now())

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
