import { useCallback } from 'react';
import { api, ApiError, NoAnswerError } from '@/api/client';
import type { RunDetail } from '@/domain/runDetails';
import type { RunDetailsLoad, RunDetailsStore } from '@/store/runDetails';
import { sessionReason } from './sessionReason';
import { useLiveData } from './useLiveData';
import { useThenRefresh } from './useThenRefresh';

type Loaded = { phase: 'missing' } | Omit<Extract<RunDetailsLoad, { phase: 'found' }>, 'offline'>;

async function readRun(signal: AbortSignal, runId: string): Promise<Loaded> {
  const run = await api.run(runId, signal);
  if (run.kind !== 'workflow') return { phase: 'missing' };
  const steps = await Promise.all(
    run.steps.map(async (effort) => {
      const session = await api.session(effort.session_id, signal);
      return {
        id: session.id,
        title: session.title,
        state: session.state,
        reason: sessionReason(session),
        agent: session.agent,
        step_id: session.orchestrator?.step_id ?? null,
        started_at: session.started_at,
        finished_at: session.finished_at,
        models: effort.models,
        usage: effort.usage,
      };
    }),
  );
  return { phase: 'found', run, steps };
}

const isRefusal = (error: unknown) => error instanceof ApiError && error.status < 500;

const NO_SUCH_RUN = [404, 422];

async function loadRun(signal: AbortSignal, runId: string): Promise<Loaded> {
  try {
    return await readRun(signal, runId);
  } catch (error) {
    if (error instanceof ApiError && NO_SUCH_RUN.includes(error.status)) return { phase: 'missing' };
    throw error;
  }
}

const LAST_STATES: readonly RunDetail['state'][] = ['completed', 'cancelled'];

const isFinished = (loaded: Loaded) =>
  loaded.phase === 'found' && LAST_STATES.includes(loaded.run.state) && loaded.run.reason?.kind !== 'cancelling';

function loadOf(data: Loaded | null, problem: unknown): RunDetailsLoad {
  if (data?.phase === 'found') return { ...data, offline: problem !== null };
  if (problem !== null && !(problem instanceof NoAnswerError))
    return { phase: 'failed', message: problem instanceof Error ? problem.message : 'The run could not be loaded.' };
  return data ?? { phase: 'loading' };
}

export function useApiRunDetails(runId: string | null, shown = true): RunDetailsStore {
  const { data, problem, change, refresh } = useLiveData(loadRun, { of: runId, paused: !shown, isFinal: isFinished });

  const { thenRefresh, answer } = useThenRefresh(refresh);
  const approve = useCallback((id: string, sessionId: string) => thenRefresh(() => api.approve(id, sessionId)), [thenRefresh]);

  const cancel = useCallback(
    async (id: string) => {
      try {
        await thenRefresh(async () => {
          const run = await api.cancelRun(id);
          if (run.kind === 'workflow') change((shown) => (shown?.phase === 'found' ? { ...shown, run } : shown));
        });
        return 'cancelled';
      } catch (error) {
        if (isRefusal(error)) throw error;
        return 'unconfirmed';
      }
    },
    [change, thenRefresh],
  );

  const answerPullRequest = useCallback<RunDetailsStore['answerPullRequest']>(
    (id, commit, choice) => thenRefresh(() => api.answerPullRequest(id, commit, choice)),
    [thenRefresh],
  );

  return { load: loadOf(data, problem), approve, answer, answerPullRequest, cancel };
}
