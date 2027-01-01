import type { api } from '@/api/client';
import type { ListedReason } from '@/domain/orchestratorRuns';

type ApiSession = Awaited<ReturnType<typeof api.session>>;
type Facts = Pick<
  ApiSession,
  'state' | 'cancelling' | 'archiving' | 'archived_at' | 'ending' | 'error_message' | 'paused_limit' | 'recovery'
>;

const WORKING_STATES: readonly ApiSession['state'][] = ['queued', 'provisioning', 'running'];

const isBeingStopped = ({ cancelling, archiving, state }: Facts) => cancelling || (archiving && WORKING_STATES.includes(state));

function pauseReason({ archiving, archived_at, ending, paused_limit, recovery }: Facts): ListedReason | null {
  if (archiving || archived_at !== null || (!ending && paused_limit === null)) return null;
  const { problem } = recovery;
  if (problem?.kind === 'node_unavailable') return { kind: problem.kind };
  if (paused_limit === null) return null;
  const { resume_at } = paused_limit;
  return problem === null ? { kind: 'usage_limit', resume_at } : { kind: problem.kind, resume_at, error: problem.error };
}

export function sessionReason(session: Facts): ListedReason | null {
  if (isBeingStopped(session)) return { kind: 'cancelling' };
  const paused = pauseReason(session);
  if (paused !== null) return paused;
  return session.state === 'failed' ? { kind: 'session_failed', error: session.error_message } : null;
}
