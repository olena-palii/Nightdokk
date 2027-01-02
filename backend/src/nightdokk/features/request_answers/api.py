from uuid import UUID

from fastapi import APIRouter
from pydantic import BaseModel, ConfigDict

from nightdokk.api.errors import http_errors
from nightdokk.core.models import CommitSha
from nightdokk.features.request_answers.service import RequestAnswers


class AboutCommit(BaseModel):
    model_config = ConfigDict(extra="forbid")

    commit: CommitSha


def build_request_answers_router(answers: RequestAnswers) -> APIRouter:
    router = APIRouter(prefix="/api/runs/{run_id}", tags=["runs"])

    @router.post("/checks/skip")
    def continue_without_checks(run_id: UUID, body: AboutCommit) -> AboutCommit:
        with http_errors((ValueError, 409)):
            answers.continue_without_checks(run_id, body.commit)
        return body

    @router.post("/checks/again")
    def check_again(run_id: UUID, body: AboutCommit) -> AboutCommit:
        with http_errors((ValueError, 409)):
            answers.check_again(run_id, body.commit)
        return body

    @router.post("/merge")
    def approve_and_merge(run_id: UUID, body: AboutCommit) -> AboutCommit:
        with http_errors((ValueError, 409)):
            answers.approve(run_id, body.commit)
        return body

    @router.post("/conflict/fix")
    def fix_conflict(run_id: UUID, body: AboutCommit) -> AboutCommit:
        with http_errors((ValueError, 409)):
            answers.fix_conflict(run_id, body.commit)
        return body

    return router
