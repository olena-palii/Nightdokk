import { create } from '../core/model.ts';
import { isUsedUp } from '../core/providerLimits.ts';
import type { ProviderEvent } from '../core/providers.ts';
import type { LimitRepositoryPort } from '../core/repositories.ts';
import { changeSession, type Recovery, type ResumeProblem, type Session } from '../core/session.ts';
import { later, type Time } from '../core/time.ts';
import { LimitWindow } from '../core/usage.ts';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const MAX_RETRIES = 3;
const RETRY_DELAY = 10 * SECOND;
const RETRY_GROWTH = 3;
const MAX_RESUME_RETRIES = 6;
const RESUME_DELAY = MINUTE;
const RESUME_GROWTH = 2;
const MAX_CONNECTION_DELAY = 15 * MINUTE;
const NODE_CHECK_DELAY = 30 * SECOND;
const OVERLOADED = 'The provider is overloaded';
export const UNFINISHED = 'The agent stopped before it finished its answer';
const STOPPED_FROM_OUTSIDE: readonly (number | null)[] = [130, 137, 143];
const UNKNOWN_RESET = 60 * MINUTE;
const RESET_MARGIN = MINUTE;
const OVERLOAD_DELAYS = [2 * MINUTE, 5 * MINUTE, 15 * MINUTE] as const;
const [, , LONGEST_OVERLOAD_DELAY] = OVERLOAD_DELAYS;

type EventOf<K extends ProviderEvent['kind']> = Extract<ProviderEvent, { kind: K }>;
type RateLimit = EventOf<'rate_limit'>;
type Retry = EventOf<'retry'>;

export interface Hold {
  readonly kind: 'hold';
  readonly resume_at: Time;
  readonly recovery: Recovery;
}

export interface Fail {
  readonly kind: 'fail';
  readonly message: string;
}

const fail = (message: string): Fail => ({ kind: 'fail', message });
const hold = (resume_at: Time, recovery: Recovery): Hold => ({ kind: 'hold', resume_at, recovery });

export const withProblem = (session: Session, problem: ResumeProblem): Session =>
  changeSession(session, { recovery: { ...session.recovery, problem } });

function holdForRetry(recovery: Recovery, { reason, message }: Retry, now: Time): Hold | Fail {
  const problem: ResumeProblem = { kind: 'retrying', error: message };
  if (reason === 'turn_limit') {
    if (recovery.continued) return fail(`The turn limit was reached again: ${message}`);
    return hold(now, { ...recovery, continued: true, problem });
  }
  const { retries } = recovery;
  if (retries >= MAX_RETRIES) return fail(`The provider failed ${String(MAX_RETRIES + 1)} times: ${message}`);
  return hold(later(now, RETRY_DELAY * RETRY_GROWTH ** retries), { ...recovery, retries: retries + 1, problem });
}

function holdForResume(recovery: Recovery, error: string, now: Time): Hold | Fail {
  const { failed_resumes } = recovery;
  if (failed_resumes >= MAX_RESUME_RETRIES) {
    return fail(`The session could not resume ${String(MAX_RESUME_RETRIES + 1)} times: ${error}`);
  }
  const waiting: Recovery = { ...recovery, failed_resumes: failed_resumes + 1, problem: { kind: 'retrying', error } };
  return hold(later(now, RESUME_DELAY * RESUME_GROWTH ** failed_resumes), waiting);
}

function holdForNode({ provider_session_id, recovery }: Session, error: string, now: Time): Hold | Fail {
  if (provider_session_id === null) {
    return fail(`Podman stopped before the provider reported a session to resume: ${error}`);
  }
  return hold(later(now, NODE_CHECK_DELAY), { ...recovery, outside_stops: 0, problem: { kind: 'node_unavailable', error } });
}

interface Circumstances {
  readonly now: Time;
  readonly isAvailable: boolean;
}

export const holdForProblem = (session: Session, error: string, { now, isAvailable }: Circumstances): Hold | Fail =>
  isAvailable ? holdForResume(session.recovery, error, now) : holdForNode(session, error, now);

export function holdForExit(session: Session, code: number | null, { now, isAvailable }: Circumstances): Hold | Fail {
  const error = `Container exit code: ${String(code ?? 'None')}`;
  if (!isAvailable) return holdForNode(session, error, now);
  const { recovery, provider_session_id } = session;
  const { outside_stops } = recovery;
  const mayGoOn = STOPPED_FROM_OUTSIDE.includes(code) && provider_session_id !== null;
  if (!mayGoOn || outside_stops >= MAX_RETRIES) return fail(error);
  const waiting: Recovery = { ...recovery, outside_stops: outside_stops + 1, problem: { kind: 'retrying', error } };
  return hold(later(now, RETRY_DELAY * RETRY_GROWTH ** outside_stops), waiting);
}

function usedUpUntil(limits: LimitRepositoryPort, provider: string, now: Time): Time | null {
  return limits
    .listLimits()
    .filter((window) => window.provider === provider && isUsedUp(window, now))
    .map(({ resets_at }) => resets_at)
    .filter((reset) => reset !== null && reset > now)
    .reduce((latest, reset) => (latest === null || (reset !== null && reset > latest) ? reset : latest), null);
}

export const withKnownLimits = (
  limits: LimitRepositoryPort,
  provider: string,
  events: readonly ProviderEvent[],
  now: Time,
): ProviderEvent[] =>
  events.map((event) => {
    const isOverload = event.kind === 'rate_limit' && event.overloaded;
    return isOverload && usedUpUntil(limits, provider, now) !== null ? { ...event, overloaded: false } : event;
  });

function knownReset(limits: LimitRepositoryPort, { provider }: Session, { resets_at, window }: RateLimit, now: Time): Time | null {
  if (resets_at === null) return usedUpUntil(limits, provider, now);
  if (window !== null) {
    const usedUp = { provider, account_id: 'default', window_kind: window, remaining_pct: 0, resets_at };
    limits.upsertLimit(create(LimitWindow, { ...usedUp, source: 'rate_limit_signal', updated_at: now }));
  }
  return resets_at;
}

function delayOfATry(overloads: number): number {
  if (overloads === 0) return UNKNOWN_RESET;
  return OVERLOAD_DELAYS[overloads - 1] ?? LONGEST_OVERLOAD_DELAY;
}

const holdUntilReset = (recovery: Recovery, reset: Time): Hold =>
  hold(later(reset, RESET_MARGIN), { ...recovery, limit_reset: reset, next_limit_try: null, overloads: 0 });

function holdForLimit(limits: LimitRepositoryPort, session: Session, event: RateLimit, now: Time): Hold | Fail {
  const reset = knownReset(limits, session, event, now);
  const { recovery } = session;
  const { limit_reset: tried, next_limit_try: nextTry } = recovery;
  if (reset !== null && tried !== null && reset <= tried) {
    return fail(`The usage limit was reached again without progress after ${tried}`);
  }
  if (reset !== null && (nextTry === null || reset > nextTry)) return holdUntilReset(recovery, reset);
  const overloads = event.overloaded ? recovery.overloads + 1 : 0;
  const problem: ResumeProblem | null = overloads > 0 ? { kind: 'overloaded', error: OVERLOADED } : null;
  const next_limit_try = later(now, delayOfATry(overloads));
  return hold(next_limit_try, { ...recovery, next_limit_try, overloads, problem });
}

export function refusedWithoutResetAt({ next_limit_try, overloads }: Recovery): Time | null {
  return next_limit_try === null ? null : later(next_limit_try, -delayOfATry(overloads));
}

export function holdForLearnedReset(limits: LimitRepositoryPort, session: Session, now: Time): Hold | null {
  const { paused_limit, recovery, provider } = session;
  if (paused_limit === null || paused_limit.resume_at !== recovery.next_limit_try) return null;
  const reset = usedUpUntil(limits, provider, now);
  return reset === null ? null : holdUntilReset({ ...recovery, problem: null }, reset);
}

export function holdForConnection({ provider_session_id, recovery }: Session, error: string, now: Time): Hold | Fail {
  if (provider_session_id === null) return fail(error);
  const { lost_connections } = recovery;
  const growing = RESUME_DELAY * RESUME_GROWTH ** Math.min(lost_connections - 1, 4);
  const delay = lost_connections === 0 ? 0 : Math.min(growing, MAX_CONNECTION_DELAY);
  const waiting: Recovery = { ...recovery, lost_connections: lost_connections + 1, problem: { kind: 'no_connection', error } };
  return hold(later(now, delay), waiting);
}

export const holdForSignIn = ({ recovery }: Session, error: string, now: Time): Hold =>
  hold(now, { ...recovery, problem: { kind: 'signed_out', error } });

export function followReconnects(session: Session, events: readonly ProviderEvent[]): Session {
  const lost = events.find((event) => event.kind === 'reconnecting');
  if (lost !== undefined) return withProblem(session, { kind: 'no_connection', error: lost.message });
  const showsNothing = events.length > 0 && events.every(({ kind }) => kind === 'warning');
  if (session.recovery.problem?.kind !== 'no_connection' || showsNothing) return session;
  return changeSession(session, { recovery: { ...session.recovery, problem: null } });
}

export function holdForEvent(
  limits: LimitRepositoryPort,
  session: Session,
  event: RateLimit | Retry | EventOf<'connection_lost'>,
  now: Time,
): Hold | Fail {
  if (event.kind === 'connection_lost') return holdForConnection(session, event.message, now);
  const outcome = event.kind === 'retry' ? holdForRetry(session.recovery, event, now) : holdForLimit(limits, session, event, now);
  const mayResume = session.provider_session_id !== null || outcome.kind === 'fail';
  return mayResume ? outcome : fail('The provider reported no session to resume');
}

const FRESH = { retries: 0, limit_reset: null, next_limit_try: null, overloads: 0, lost_connections: 0 } as const;

export function progressed(session: Session, { kind }: ProviderEvent): Session {
  const { recovery } = session;
  if (kind === 'conversation_lost') return changeSession(session, { recovery: { ...recovery, conversation_lost: true } });
  const isProgress = kind === 'tool_call' || kind === 'tool_result' || kind === 'completed';
  const isFresh = (Object.keys(FRESH) as (keyof typeof FRESH)[]).every((name) => recovery[name] === FRESH[name]);
  return !isProgress || isFresh ? session : changeSession(session, { recovery: { ...recovery, ...FRESH } });
}
