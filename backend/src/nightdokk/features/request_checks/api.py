from uuid import UUID

from fastapi import APIRouter
from pydantic import BaseModel, ConfigDict

from nightdokk.api.errors import http_errors
from nightdokk.core.models import CommitSha
from nightdokk.features.request_checks.service import RequestAnswers


class AboutCommit(BaseModel):
    model_config = ConfigDict(extra="forbid")

    commit: CommitSha


def build_request_checks_router(answers: RequestAnswers) -> APIRouter:
    router = APIRouter(prefix="/api/runs/{run_id}/checks", tags=["runs"])

    @router.post("/skip")
    def continue_without_checks(run_id: UUID, body: AboutCommit) -> AboutCommit:
        with http_errors((ValueError, 409)):
            answers.continue_without_checks(run_id, body.commit)
        return body

    @router.post("/again")
    def check_again(run_id: UUID, body: AboutCommit) -> AboutCommit:
        with http_errors((ValueError, 409)):
            answers.check_again(run_id, body.commit)
        return body

    return router
