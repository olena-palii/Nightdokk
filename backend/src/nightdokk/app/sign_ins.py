import logging
from collections.abc import Iterable, Sequence
from threading import Lock
from uuid import UUID

from nightdokk.app.session_host import SessionHost
from nightdokk.core.connection import StartRefusedError
from nightdokk.core.models import ResumeProblem, Session
from nightdokk.core.ports import ProviderEvent
from nightdokk.core.queue_holds import QueueHold
from nightdokk.core.sign_ins import SignIn, SignInRepositoryPort, StartAnswer, shown_sign_in
from nightdokk.core.start_pace import shows_overload, shows_work

_logger = logging.getLogger(__name__)
_SIGNED_OUT = ResumeProblem(kind="signed_out", error="The provider is signed out")
_OVERLOADED = ResumeProblem(kind="overloaded", error="The provider is overloaded")


def _problem_of(answer: StartAnswer) -> ResumeProblem | None:
    match answer:
        case StartAnswer.MAY_START:
            return None
        case StartAnswer.AFTER_AN_OVERLOAD:
            return _OVERLOADED
        case StartAnswer.NEEDS_SIGN_IN | StartAnswer.AFTER_THE_TRY:
            return _SIGNED_OUT


class SignIns:
    def __init__(
        self, host: SessionHost, sign_ins: SignInRepositoryPort, providers: Iterable[str]
    ) -> None:
        self._host = host
        self._marks = host.storage.sign_in_marks
        self._sign_ins = sign_ins
        self._providers = tuple(providers)
        self._stored: dict[str, str] = {}
        self._reported: set[str] = set()
        self._reading = Lock()

    def list_sign_ins(self) -> list[SignIn]:
        return [self._sign_ins.get_sign_in(provider) for provider in sorted(self._providers)]

    def try_again(self, provider: str) -> SignIn:
        if provider not in self._providers:
            raise LookupError(f"Nightdokk has no provider {provider}")
        self._sign_ins.note_sign_in(provider)
        return self._sign_ins.get_sign_in(provider)

    def may_start(self, provider: str, session_id: UUID | None) -> bool:
        return self._answer(provider, session_id) == StartAnswer.MAY_START

    def resume_hold(self, session: Session) -> ResumeProblem | None:
        return _problem_of(self._answer(session.provider, session.id))

    def queue_hold(self, provider: str, session_id: UUID | None) -> QueueHold | None:
        match self._answer(provider, session_id):
            case StartAnswer.MAY_START:
                return None
            case StartAnswer.NEEDS_SIGN_IN:
                message = f"Signed out of {provider}. Sign in: npm run auth:{provider}"
            case StartAnswer.AFTER_THE_TRY:
                message = f"After a sign-in to {provider}, one run tries it before the others start"
            case StartAnswer.AFTER_AN_OVERLOAD:
                message = f"After an overload of {provider}, fewer runs start at once"
                until = self._sign_ins.get_pace(provider).pause_ends(self._host.clock.now())
                return QueueHold(kind="overloaded", provider=provider, message=message, until=until)
        return QueueHold(kind="signed_out", provider=provider, message=message)

    def _answer(self, provider: str, session_id: UUID | None) -> StartAnswer:
        return self._sign_ins.answer_start(provider, session_id, self._host.clock.now)

    def note_start(self, session: Session, *, is_held: bool = False) -> None:
        with self._reading:
            self._save_mark(session.provider)
        if not is_held:
            self._sign_ins.note_start(session.id, session.provider)
            return
        now = self._host.clock.now
        answer = self._sign_ins.note_held_start(session.id, session.provider, now)
        problem = _problem_of(answer)
        if problem is not None:
            raise StartRefusedError(problem)

    def note_output(self, session: Session, events: Sequence[ProviderEvent]) -> None:
        works = shown_sign_in(events)
        if works is not None:
            self._sign_ins.note_shown(session.id, session.provider, works)
        if shows_work(events):
            self._sign_ins.note_work(session.id, session.provider)
        elif shows_overload(events):
            self._sign_ins.note_overload(session.id, session.provider, self._host.clock.now())

    def read_marks(self) -> None:
        for provider in self._providers:
            try:
                with self._reading:
                    self._save_mark(provider)
            except Exception:
                _logger.exception("The mark of a sign-in to %s could not be saved", provider)

    def _save_mark(self, provider: str) -> None:
        mark = self._read_mark(provider)
        if mark and mark != self._stored.get(provider):
            self._sign_ins.note_mark(provider, mark)
            self._stored[provider] = mark

    def _read_mark(self, provider: str) -> str | None:
        mark = None
        try:
            mark = (self._marks / provider).read_text(encoding="utf-8").strip()
        except FileNotFoundError:
            pass
        except (OSError, ValueError):
            if provider not in self._reported:
                _logger.exception("The mark of a sign-in to %s is tried again", provider)
            self._reported.add(provider)
            return None
        self._reported.discard(provider)
        return mark
