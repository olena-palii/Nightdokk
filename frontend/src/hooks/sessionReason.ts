import type { api } from '@/api/client';
import type { ListedReason } from '@/domain/orchestratorRuns';

type ApiSession = Awaited<ReturnType<typeof api.session>>;
type Facts = Pick<
  ApiSession,
  'state' | 'cancelling' | 'archiving' | 'archived_at' | 'ending' | 'error_message' | 'paused_limit' | 'provider' | 'recovery'
>;

const WORKING_STATES: readonly ApiSession['state'][] = ['queued', 'provisioning', 'running'];

const isBeingStopped = ({ cancelling, archiving, state }: Facts) => cancelling || (archiving && WORKING_STATES.includes(state));

const isShut = ({ archiving, archived_at }: Facts) => archiving || archived_at !== null;

const hasNoConnection = ({ state, recovery }: Facts) =>
  (state === 'running' || state === 'paused_limit') && recovery.problem?.kind === 'no_connection';

function waitingReason({ provider, recovery: { problem } }: Facts, resume_at: string): ListedReason {
  if (problem === null) return { kind: 'usage_limit', resume_at };
  if (problem.kind === 'overloaded') return { kind: problem.kind, provider, resume_at };
  return problem.kind === 'signed_out' ? { kind: problem.kind, provider } : { kind: 'retrying', resume_at, error: problem.error };
}

function pauseReason(session: Facts): ListedReason | null {
  if (isShut(session)) return null;
  if (hasNoConnection(session)) return { kind: 'no_connection' };
  const { ending, paused_limit, recovery } = session;
  if (!ending && paused_limit === null) return null;
  const { problem } = recovery;
  if (problem?.kind === 'node_unavailable') return { kind: problem.kind };
  if (paused_limit === null) return null;
  return waitingReason(session, paused_limit.resume_at);
}

export function sessionReason(session: Facts): ListedReason | null {
  if (isBeingStopped(session)) return { kind: 'cancelling' };
  const paused = pauseReason(session);
  if (paused !== null) return paused;
  return session.state === 'failed' ? { kind: 'session_failed', error: session.error_message } : null;
}
