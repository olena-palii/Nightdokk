from fastapi import APIRouter

from nightdokk.adapters.sqlite.database import Database
from nightdokk.core.ports import ClockPort
from nightdokk.features.request_answers.api import build_request_answers_router
from nightdokk.features.request_answers.service import RequestAnswers
from nightdokk.features.request_answers.sqlite import SqliteRequestAnswersRepository


def router(database: Database, clock: ClockPort) -> APIRouter:
    answers = RequestAnswers(SqliteRequestAnswersRepository(database), clock)
    return build_request_answers_router(answers)
