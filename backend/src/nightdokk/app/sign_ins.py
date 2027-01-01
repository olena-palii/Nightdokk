import logging
from collections.abc import Iterable, Sequence
from threading import Lock
from uuid import UUID

from nightdokk.app.session_host import SessionHost
from nightdokk.core.models import Session
from nightdokk.core.ports import ProviderEvent
from nightdokk.core.queue_holds import QueueHold
from nightdokk.core.sign_ins import SignIn, SignInRepositoryPort, StartAnswer, shown_sign_in

_logger = logging.getLogger(__name__)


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

    def queue_hold(self, provider: str, session_id: UUID | None) -> QueueHold | None:
        match self._answer(provider, session_id):
            case StartAnswer.MAY_START:
                return None
            case StartAnswer.NEEDS_SIGN_IN:
                message = f"Signed out of {provider}. Sign in: npm run auth:{provider}"
            case StartAnswer.AFTER_THE_TRY:
                message = f"After a sign-in to {provider}, one run tries it before the others start"
        return QueueHold(kind="signed_out", provider=provider, message=message)

    def _answer(self, provider: str, session_id: UUID | None) -> StartAnswer:
        return self._sign_ins.answer_start(provider, session_id, self._host.clock.now)

    def note_start(self, session: Session) -> None:
        with self._reading:
            self._save_mark(session.provider)
        self._sign_ins.note_start(session.id, session.provider)

    def note_output(self, session: Session, events: Sequence[ProviderEvent]) -> None:
        works = shown_sign_in(events)
        if works is not None:
            self._sign_ins.note_shown(session.id, session.provider, works)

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
