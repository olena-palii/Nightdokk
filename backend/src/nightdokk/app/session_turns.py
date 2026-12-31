from collections.abc import Callable, Generator
from contextlib import contextmanager
from enum import Enum, auto
from threading import Condition
from uuid import UUID

from nightdokk.core.ports import NodeUnavailableError

LAUNCH_WAIT_SECONDS = 60


class Turn(Enum):
    CHANGE = auto()
    END = auto()
    STOP = auto()


type Outlasts = tuple[Turn | None, ...]

NOTHING: Outlasts = ()
AN_END: Outlasts = (Turn.END, Turn.STOP)
ANYTHING: Outlasts = (None, *Turn)


class Cancel:
    def __init__(self, session_id: UUID) -> None:
        self.session_id = session_id


class SessionTurns:
    def __init__(self) -> None:
        self._holders: dict[UUID, Turn] = {}
        self._cancels: list[Cancel] = []
        self._reports: list[UUID] = []
        self._changed = Condition()

    def is_cancelled(self, session_id: UUID) -> bool:
        with self._changed:
            return any(cancel.session_id == session_id for cancel in self._cancels)

    def begin_stop(self, session_id: UUID) -> None:
        with self._changed:
            self._holders[session_id] = Turn.STOP

    def is_ending(self, session_id: UUID) -> bool:
        with self._changed:
            stops = self._holders.get(session_id) is Turn.STOP
            return stops or self.is_cancelled(session_id)

    def _is_free(self, session_id: UUID) -> bool:
        return session_id not in self._holders and not self.is_cancelled(session_id)

    def wait_for_turn(
        self, session_id: UUID, ready: Callable[[], bool], outlasts: Outlasts
    ) -> None:
        while not self._changed.wait_for(ready, LAUNCH_WAIT_SECONDS):
            if self._holders.get(session_id) not in outlasts:
                raise NodeUnavailableError

    def _release(self, session_id: UUID) -> None:
        with self._changed:
            del self._holders[session_id]
            self._changed.notify_all()

    @contextmanager
    def holding(self, session_id: UUID) -> Generator[None]:
        try:
            yield
        finally:
            self._release(session_id)

    @contextmanager
    def turn(self, session_id: UUID, turn: Turn, outlasts: Outlasts) -> Generator[None]:
        with self._changed:
            self.wait_for_turn(session_id, lambda: self._is_free(session_id), outlasts)
            self._holders[session_id] = turn
        with self.holding(session_id):
            yield

    @contextmanager
    def turn_if_free(self, session_id: UUID) -> Generator[bool]:
        with self._changed:
            free = self._is_free(session_id)
            if free:
                self._holders[session_id] = Turn.CHANGE
        if not free:
            yield False
            return
        with self.holding(session_id):
            yield True

    @contextmanager
    def _turn_unless_cancelled(
        self, session_id: UUID, ready: Callable[[], bool], outlasts: Outlasts
    ) -> Generator[bool]:
        with self._changed:
            self.wait_for_turn(
                session_id, lambda: self.is_cancelled(session_id) or ready(), outlasts
            )
            cancelled = self.is_cancelled(session_id)
            if not cancelled:
                self._holders[session_id] = Turn.END
        if cancelled:
            yield False
            return
        with self.holding(session_id):
            yield True

    @contextmanager
    def _reporting(self, session_id: UUID) -> Generator[None]:
        with self._changed:
            self._reports.append(session_id)
        try:
            yield
        finally:
            with self._changed:
                self._reports.remove(session_id)
                self._changed.notify_all()

    @contextmanager
    def turn_of_a_report(self, session_id: UUID) -> Generator[bool]:
        def ready() -> bool:
            return session_id not in self._holders

        with (
            self._reporting(session_id),
            self._turn_unless_cancelled(session_id, ready, ANYTHING) as free,
        ):
            yield free

    @contextmanager
    def turn_of_a_stop(self, session_id: UUID) -> Generator[bool]:
        def ready() -> bool:
            return session_id not in self._holders and session_id not in self._reports

        with self._turn_unless_cancelled(session_id, ready, AN_END) as free:
            yield free

    def ask(self, cancel: Cancel) -> None:
        with self._changed:
            self._cancels.append(cancel)
            self._changed.notify_all()

    def withdraw(self, cancel: Cancel) -> None:
        with self._changed:
            if cancel in self._cancels:
                self._cancels.remove(cancel)
            self._changed.notify_all()

    @contextmanager
    def turn_of(self, cancel: Cancel) -> Generator[None]:
        session_id = cancel.session_id
        with self._changed:
            self.wait_for_turn(session_id, lambda: session_id not in self._holders, AN_END)
            self._holders[session_id] = Turn.END
        with self.holding(session_id):
            yield
