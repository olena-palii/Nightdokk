import type { api } from '@/api/client';
import type { ListedReason } from '@/domain/orchestratorRuns';

type ApiSession = Awaited<ReturnType<typeof api.session>>;

export function sessionReason(
  session: Pick<ApiSession, 'state' | 'cancelling' | 'error_message' | 'paused_limit' | 'recovery'>,
): ListedReason | null {
  if (session.cancelling) return { kind: 'cancelling' };
  if (session.paused_limit !== null) {
    const { resume_at } = session.paused_limit;
    const { problem } = session.recovery;
    if (problem === null) return { kind: 'usage_limit', resume_at };
    return problem.kind === 'node_unavailable' ? { kind: problem.kind } : { kind: problem.kind, resume_at, error: problem.error };
  }
  return session.state === 'failed' ? { kind: 'session_failed', error: session.error_message } : null;
}
