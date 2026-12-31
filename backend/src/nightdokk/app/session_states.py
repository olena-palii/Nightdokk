from nightdokk.app import recovery
from nightdokk.app.session_repositories import SessionRepositories
from nightdokk.app.stops import Stopped, progress_changes, stop_changes
from nightdokk.core.models import (
    DomainEvent,
    Ending,
    EventPayload,
    PausedLimitInfo,
    Session,
    StateChangedPayload,
)
from nightdokk.core.ports import ClockPort
from nightdokk.core.state_machine import SessionState, transition


class SessionStates:
    def __init__(self, repositories: SessionRepositories, clock: ClockPort) -> None:
        self._sessions = repositories.sessions
        self._events = repositories.events
        self._actions = repositories.actions
        self._clock = clock

    def event(self, session: Session, payload: EventPayload) -> DomainEvent:
        return self._events.append_event(
            session.id, payload.kind, payload.model_dump_json(), self._clock.now()
        )

    def _open_question(self, session: Session, state: SessionState) -> int | None:
        if state != SessionState.WAITING_INPUT:
            return None
        return self._events.list_events(session.id, kind="input_requested")[-1].id

    def move(
        self,
        session: Session,
        state: SessionState,
        *,
        paused: PausedLimitInfo | None = None,
        error: str | Stopped | None = None,
    ) -> Session:
        state = transition(session.state, state)
        updated = session.validated_copy(
            paused_limit=paused,
            question_id=self._open_question(session, state),
            **progress_changes(session, state, self._clock.now()),
            **stop_changes(session, error),
        )
        with self._sessions.stream_transaction():
            self._sessions.update_session(updated)
            self.event(updated, StateChangedPayload(state=state))
        return updated

    def save_ending(self, session: Session, ending: Ending) -> Session:
        if session.container_id is None:
            raise ValueError("Only a session with a container can end its work")
        self._sessions.update_session(session)
        self._actions.save_ending(session.id, session.container_id, ending, self._clock.now())
        return session.validated_copy(ending=True)

    def save_failure(self, session: Session, error: str | Stopped) -> Session:
        stopped = isinstance(error, Stopped)
        ending = Ending(
            state=SessionState.FAILED,
            error=error.message if stopped else error,
            stop=error.kind if stopped else None,
        )
        return self.save_ending(session, ending)

    def carry_out_ending(self, session: Session) -> Session:
        ending = self._actions.waiting_ending(session.id)
        error = ending.error
        if ending.stop is not None:
            error = Stopped(ending.stop, ending.error or "")
        with self._sessions.stream_transaction():
            self._actions.carried_out(session.id, self._clock.now())
            current = session.validated_copy(ending=False)
            return self.move(current, ending.state, paused=ending.paused, error=error)

    def hold(self, session: Session, outcome: recovery.Hold | recovery.Fail) -> Session:
        if isinstance(outcome, recovery.Fail):
            if session.state == SessionState.RUNNING:
                return self.save_failure(session, outcome.message)
            return self.move(session, SessionState.FAILED, error=outcome.message)
        paused = PausedLimitInfo(resume_at=outcome.resume_at)
        held = session.validated_copy(recovery=outcome.recovery)
        if session.state == SessionState.RUNNING:
            return self.save_ending(held, Ending(state=SessionState.PAUSED_LIMIT, paused=paused))
        held = held.validated_copy(paused_limit=paused)
        self._sessions.update_session(held)
        return held
