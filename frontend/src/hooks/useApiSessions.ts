import { useCallback } from 'react';
import { api } from '@/api/client';
import type { ListedSession } from '@/domain/listedSessions';
import type { SessionsStore } from '@/store/sessions';
import { connectionOf } from './connectionOf';
import { sessionReason } from './sessionReason';
import { useLiveData } from './useLiveData';
import { useThenRefresh } from './useThenRefresh';

const NO_SESSIONS: readonly ListedSession[] = [];

async function loadSessions(signal: AbortSignal): Promise<readonly ListedSession[]> {
  const [sessions, runs] = await Promise.all([api.allSessions(signal), api.sessionRuns(signal)]);
  const runOf = new Map(runs.flatMap((run) => (run.kind === 'session' ? [[run.id, run] as const] : [])));
  return sessions.map((session) => {
    const run = runOf.get(session.id);
    const { orchestrator: step } = session;
    return {
      id: session.id,
      title: session.title,
      agent: session.agent,
      branch: session.branch_name,
      state: session.state,
      reason: run?.state === session.state ? run.reason : sessionReason(session),
      question: run?.question ?? null,
      tags: run?.tags ?? [],
      usage: run?.usage ?? null,
      step: step && { runId: step.run_id, name: step.step_id },
      started_at: session.started_at,
      finished_at: session.finished_at,
      updated_at: session.updated_at,
      archived_at: session.archived_at,
      archiving: session.archiving,
    };
  });
}

export function useApiSessions(shown: boolean): SessionsStore {
  const { data, answered, problem, refresh } = useLiveData(loadSessions, { paused: !shown });

  const { thenRefresh, answer } = useThenRefresh(refresh);
  const previewArchive = useCallback(async (sessionId: string) => {
    const { stops_agent, uncommitted_changes } = await api.previewArchive(sessionId);
    return { stopsAgent: stops_agent, uncommittedChanges: uncommitted_changes };
  }, []);
  const archive = useCallback((sessionId: string) => thenRefresh(() => api.archive(sessionId)), [thenRefresh]);

  return { connection: connectionOf(answered, problem), answered, sessions: data ?? NO_SESSIONS, answer, previewArchive, archive };
}
