from uuid import UUID, uuid4

from nightdokk.core.ports import ClockPort
from nightdokk.features.issues.models import Decision, Issue, NewIssue
from nightdokk.features.issues.ports import IssueRepositoryPort


class UnknownRunError(LookupError):
    pass


class UnknownIssueError(LookupError):
    pass


class IssueService:
    def __init__(self, repository: IssueRepositoryPort, clock: ClockPort) -> None:
        self._repository = repository
        self._clock = clock

    def list_for_run(self, run_id: UUID) -> list[Issue]:
        self._require_run(run_id)
        return self._repository.list_for_run(run_id)

    def add_by_user(self, run_id: UUID, new: NewIssue) -> Issue:
        self._require_run(run_id)
        issue = Issue(
            id=uuid4(),
            run_id=run_id,
            source="user",
            found_by=None,
            title=new.title,
            details=new.details,
            priority=new.priority,
            tags=tuple(new.tags),
            decision=None,
            process_cause=new.process_cause,
            created_at=self._clock.now(),
        )
        self._repository.add(issue)
        return issue

    def decide(self, issue_id: UUID, decision: Decision) -> Issue:
        issue = self._repository.set_decision(issue_id, decision)
        if issue is None:
            raise UnknownIssueError(f"Issue {issue_id} does not exist")
        return issue

    def _require_run(self, run_id: UUID) -> None:
        if not self._repository.run_exists(run_id):
            raise UnknownRunError(f"Run {run_id} does not exist")
