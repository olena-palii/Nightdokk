from nightdokk.app import recovery
from nightdokk.app.session_repositories import SessionRepositories
from nightdokk.app.stops import Stopped, progress_changes, stop_changes
from nightdokk.core.endings import Ending
from nightdokk.core.models import (
    DomainEvent,
    EventPayload,
    PausedLimitInfo,
    Session,
    StateChangedPayload,
)
from nightdokk.core.ports import ClockPort
from nightdokk.core.state_machine import SessionState, transition

_WORKING = (SessionState.QUEUED, SessionState.PROVISIONING, SessionState.RUNNING)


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

    def move(
        self,
        session: Session,
        state: SessionState,
        *,
        ending: Ending | None = None,
        error: str | Stopped | None = None,
    ) -> Session:
        state = transition(session.state, state)
        updated = session.validated_copy(
            paused_limit=ending.paused if ending else None,
            question_id=ending.question_id if ending else None,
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
            return self.move(current, ending.state, ending=ending, error=error)

    def close(self, session: Session) -> Session:
        now = self._clock.now()
        with self._sessions.stream_transaction():
            self._actions.carried_out(session.id, now)
            current = session.validated_copy(cancelling=False, archiving=False)
            if session.cancelling or session.state in _WORKING:
                current = self.move(current, SessionState.CANCELLED)
            if session.archiving:
                current = current.validated_copy(archived_at=now, updated_at=now)
                self._sessions.update_session(current)
        return current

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
