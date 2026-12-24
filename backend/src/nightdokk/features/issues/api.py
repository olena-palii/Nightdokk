from uuid import UUID

from fastapi import APIRouter

from nightdokk.api.errors import http_errors
from nightdokk.features.issues.models import Decision, Issue, NewIssue
from nightdokk.features.issues.service import IssueService, UnknownIssueError, UnknownRunError


def build_issues_router(service: IssueService) -> APIRouter:
    router = APIRouter(prefix="/api", tags=["issues"])

    @router.get("/runs/{run_id}/issues")
    def list_issues(run_id: UUID) -> list[Issue]:
        with http_errors((UnknownRunError, 404)):
            return service.list_for_run(run_id)

    @router.post("/runs/{run_id}/issues", status_code=201)
    def add_issue(run_id: UUID, body: NewIssue) -> Issue:
        with http_errors((UnknownRunError, 404)):
            return service.add_by_user(run_id, body)

    @router.put("/issues/{issue_id}/decision")
    def set_decision(issue_id: UUID, body: Decision) -> Issue:
        with http_errors((UnknownIssueError, 404)):
            return service.decide(issue_id, body)

    return router
