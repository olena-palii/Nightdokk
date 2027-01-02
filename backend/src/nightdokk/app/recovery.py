from collections.abc import Sequence
from dataclasses import dataclass, replace
from datetime import datetime, timedelta

from nightdokk.core.connection import ConnectionLostEvent, ReconnectingEvent
from nightdokk.core.models import LimitWindow, Recovery, ResumeProblem, Session
from nightdokk.core.ports import (
    CompletedEvent,
    ConversationLostEvent,
    ProviderEvent,
    RateLimitEvent,
    RetryEvent,
    ToolCallEvent,
    ToolResultEvent,
    WarningEvent,
)
from nightdokk.core.provider_limits import LimitRepositoryPort, is_used_up

MAX_RETRIES = 3
RETRY_DELAY = timedelta(seconds=10)
RETRY_GROWTH = 3
MAX_RESUME_RETRIES = 6
RESUME_DELAY = timedelta(minutes=1)
RESUME_GROWTH = 2
MAX_CONNECTION_DELAY = timedelta(minutes=15)
NODE_CHECK_DELAY = timedelta(seconds=30)
OVERLOADED = "The provider is overloaded"
UNFINISHED = "The agent stopped before it finished its answer"
STOPPED_FROM_OUTSIDE = (130, 137, 143)
UNKNOWN_RESET = timedelta(hours=1)
RESET_MARGIN = timedelta(minutes=1)
OVERLOAD_DELAYS = (timedelta(minutes=2), timedelta(minutes=5), timedelta(minutes=15))


@dataclass(frozen=True)
class Hold:
    resume_at: datetime
    recovery: Recovery


@dataclass(frozen=True)
class Fail:
    message: str


def hold_for_retry(recovery: Recovery, event: RetryEvent, now: datetime) -> Hold | Fail:
    problem = ResumeProblem(kind="retrying", error=event.message)
    if event.reason == "turn_limit":
        if recovery.continued:
            return Fail(f"The turn limit was reached again: {event.message}")
        return Hold(now, recovery.validated_copy(continued=True, problem=problem))
    if recovery.retries >= MAX_RETRIES:
        return Fail(f"The provider failed {MAX_RETRIES + 1} times: {event.message}")
    delay = RETRY_DELAY * RETRY_GROWTH**recovery.retries
    retries = recovery.retries + 1
    return Hold(now + delay, recovery.validated_copy(retries=retries, problem=problem))


def _hold_for_resume(recovery: Recovery, error: str, now: datetime) -> Hold | Fail:
    if recovery.failed_resumes >= MAX_RESUME_RETRIES:
        return Fail(f"The session could not resume {MAX_RESUME_RETRIES + 1} times: {error}")
    delay = RESUME_DELAY * RESUME_GROWTH**recovery.failed_resumes
    problem = ResumeProblem(kind="retrying", error=error)
    failed = recovery.failed_resumes + 1
    return Hold(now + delay, recovery.validated_copy(failed_resumes=failed, problem=problem))


def _hold_for_node(session: Session, error: str, now: datetime) -> Hold | Fail:
    if session.provider_session_id is None:
        return Fail(f"Podman stopped before the provider reported a session to resume: {error}")
    problem = ResumeProblem(kind="node_unavailable", error=error)
    waiting = session.recovery.validated_copy(outside_stops=0, problem=problem)
    return Hold(now + NODE_CHECK_DELAY, waiting)


def hold_for_problem(session: Session, error: str, now: datetime, available: bool) -> Hold | Fail:
    if available:
        return _hold_for_resume(session.recovery, error, now)
    return _hold_for_node(session, error, now)


def hold_for_exit(
    session: Session, code: int | None, now: datetime, available: bool
) -> Hold | Fail:
    error = f"Container exit code: {code}"
    if not available:
        return _hold_for_node(session, error, now)
    if code not in STOPPED_FROM_OUTSIDE or session.provider_session_id is None:
        return Fail(error)
    stops = session.recovery.outside_stops
    if stops >= MAX_RETRIES:
        return Fail(error)
    problem = ResumeProblem(kind="retrying", error=error)
    stopped = session.recovery.validated_copy(outside_stops=stops + 1, problem=problem)
    return Hold(now + RETRY_DELAY * RETRY_GROWTH**stops, stopped)


def _used_up_until(limits: LimitRepositoryPort, provider: str, now: datetime) -> datetime | None:
    known = [
        window.resets_at
        for window in limits.list_limits()
        if window.provider == provider
        and is_used_up(window, now)
        and window.resets_at is not None
        and window.resets_at > now
    ]
    return max(known, default=None)


def with_known_limits(
    limits: LimitRepositoryPort, provider: str, events: Sequence[ProviderEvent], now: datetime
) -> list[ProviderEvent]:
    return [
        replace(event, overloaded=False)
        if isinstance(event, RateLimitEvent)
        and event.overloaded
        and _used_up_until(limits, provider, now) is not None
        else event
        for event in events
    ]


def _known_reset(
    limits: LimitRepositoryPort, session: Session, event: RateLimitEvent, now: datetime
) -> datetime | None:
    if event.resets_at is not None:
        if event.window is not None:
            limits.upsert_limit(
                LimitWindow(
                    provider=session.provider,
                    account_id="default",
                    window_kind=event.window,
                    remaining_pct=0.0,
                    resets_at=event.resets_at,
                    source="rate_limit_signal",
                    updated_at=now,
                )
            )
        return event.resets_at
    return _used_up_until(limits, session.provider, now)


def hold_for_limit(
    limits: LimitRepositoryPort, session: Session, event: RateLimitEvent, now: datetime
) -> Hold | Fail:
    reset = _known_reset(limits, session, event, now)
    recovery = session.recovery
    tried, next_try = recovery.limit_reset, recovery.next_limit_try
    if reset is not None and tried is not None and reset <= tried:
        return Fail(f"The usage limit was reached again without progress after {tried.isoformat()}")
    if reset is not None and (next_try is None or reset > next_try):
        waiting = recovery.validated_copy(limit_reset=reset, next_limit_try=None, overloads=0)
        return Hold(reset + RESET_MARGIN, waiting)
    overloads = recovery.overloads + 1 if event.overloaded else 0
    problem = ResumeProblem(kind="overloaded", error=OVERLOADED) if overloads else None
    next_try = now + _delay_of_a_try(overloads)
    return Hold(
        next_try,
        recovery.validated_copy(next_limit_try=next_try, overloads=overloads, problem=problem),
    )


def _delay_of_a_try(overloads: int) -> timedelta:
    if not overloads:
        return UNKNOWN_RESET
    return OVERLOAD_DELAYS[min(overloads, len(OVERLOAD_DELAYS)) - 1]


def refused_without_reset_at(recovery: Recovery) -> datetime | None:
    if recovery.next_limit_try is None:
        return None
    return recovery.next_limit_try - _delay_of_a_try(recovery.overloads)


def hold_for_learned_reset(
    limits: LimitRepositoryPort, session: Session, now: datetime
) -> Hold | None:
    paused, recovery = session.paused_limit, session.recovery
    if paused is None or paused.resume_at != recovery.next_limit_try:
        return None
    reset = _used_up_until(limits, session.provider, now)
    if reset is None:
        return None
    waiting = recovery.validated_copy(
        limit_reset=reset, next_limit_try=None, overloads=0, problem=None
    )
    return Hold(reset + RESET_MARGIN, waiting)


def hold_for_connection(session: Session, error: str, now: datetime) -> Hold | Fail:
    if session.provider_session_id is None:
        return Fail(error)
    recovery = session.recovery
    delay = timedelta()
    if recovery.lost_connections:
        growing = RESUME_DELAY * RESUME_GROWTH ** min(recovery.lost_connections - 1, 4)
        delay = min(growing, MAX_CONNECTION_DELAY)
    waiting = recovery.validated_copy(
        lost_connections=recovery.lost_connections + 1,
        problem=ResumeProblem(kind="no_connection", error=error),
    )
    return Hold(now + delay, waiting)


def hold_for_sign_in(session: Session, error: str, now: datetime) -> Hold:
    problem = ResumeProblem(kind="signed_out", error=error)
    return Hold(now, session.recovery.validated_copy(problem=problem))


def without_connection(session: Session, error: str) -> Session:
    return with_problem(session, ResumeProblem(kind="no_connection", error=error))


def with_problem(session: Session, problem: ResumeProblem) -> Session:
    return session.validated_copy(recovery=session.recovery.validated_copy(problem=problem))


def follow_reconnects(session: Session, events: Sequence[ProviderEvent]) -> Session:
    for event in events:
        if isinstance(event, ReconnectingEvent):
            return without_connection(session, event.message)
    problem = session.recovery.problem
    if problem is None or problem.kind != "no_connection":
        return session
    if events and all(isinstance(event, WarningEvent) for event in events):
        return session
    return session.validated_copy(recovery=session.recovery.validated_copy(problem=None))


def hold_for_event(
    limits: LimitRepositoryPort,
    session: Session,
    event: RateLimitEvent | RetryEvent | ConnectionLostEvent,
    now: datetime,
) -> Hold | Fail:
    if isinstance(event, ConnectionLostEvent):
        return hold_for_connection(session, event.message, now)
    if isinstance(event, RetryEvent):
        outcome = hold_for_retry(session.recovery, event, now)
    else:
        outcome = hold_for_limit(limits, session, event, now)
    if session.provider_session_id is None and isinstance(outcome, Hold):
        return Fail("The provider reported no session to resume")
    return outcome


def progressed(session: Session, event: ProviderEvent) -> Session:
    recovery = session.recovery
    if isinstance(event, ConversationLostEvent):
        lost = recovery.validated_copy(conversation_lost=True)
        return session.validated_copy(recovery=lost)
    if not isinstance(event, (ToolCallEvent, ToolResultEvent, CompletedEvent)):
        return session
    fresh = recovery.validated_copy(
        retries=0, limit_reset=None, next_limit_try=None, overloads=0, lost_connections=0
    )
    return session if fresh == recovery else session.validated_copy(recovery=fresh)
