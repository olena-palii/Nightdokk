from nightdokk.app.stops import SessionArchivedError
from nightdokk.core.models import Session
from nightdokk.core.state_machine import SessionState


class QuestionNotCurrentError(ValueError):
    pass


def require_open_question(session: Session, question_id: int) -> None:
    if session.archiving or session.archived_at is not None:
        raise SessionArchivedError
    if session.state != SessionState.WAITING_INPUT:
        raise ValueError("The session is not waiting for input")
    if session.question_id != question_id:
        raise QuestionNotCurrentError("This question is no longer the current one")
