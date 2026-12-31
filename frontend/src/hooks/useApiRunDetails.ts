import { useCallback } from 'react';
import { api, ApiError } from '@/api/client';
import type { RunDetailsLoad, RunDetailsStore } from '@/store/runDetails';
import { useLiveData } from './useLiveData';

type StepReason = Extract<RunDetailsLoad, { phase: 'found' }>['steps'][number]['reason'];

type Loaded = { phase: 'missing' } | Omit<Extract<RunDetailsLoad, { phase: 'found' }>, 'offline'>;

type ApiSession = Awaited<ReturnType<typeof api.session>>;

function stepReason(session: Pick<ApiSession, 'state' | 'cancelling' | 'error_message' | 'paused_limit' | 'recovery'>): StepReason {
  if (session.cancelling) return { kind: 'cancelling' };
  const waits = session.state === 'running' || session.state === 'paused_limit';
  if (waits && session.recovery.problem?.kind === 'no_connection') return { kind: 'no_connection' };
  if (session.paused_limit !== null) {
    const { resume_at } = session.paused_limit;
    const { problem } = session.recovery;
    if (problem === null) return { kind: 'usage_limit', resume_at };
    return problem.kind === 'retrying' ? { kind: problem.kind, resume_at, error: problem.error } : { kind: problem.kind };
  }
  return session.state === 'failed' ? { kind: 'session_failed', error: session.error_message } : null;
}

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
        reason: stepReason(session),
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

const NO_SUCH_RUN = [404, 422];

async function loadRun(signal: AbortSignal, runId: string): Promise<Loaded> {
  try {
    return await readRun(signal, runId);
  } catch (error) {
    if (error instanceof ApiError && NO_SUCH_RUN.includes(error.status)) return { phase: 'missing' };
    throw error;
  }
}

const isFinished = (loaded: Loaded) => loaded.phase === 'found' && loaded.run.finished_at !== null;

function loadOf(data: Loaded | null, problem: unknown): RunDetailsLoad {
  if (data?.phase === 'found') return { ...data, offline: problem !== null };
  if (problem !== null) return { phase: 'failed', message: problem instanceof Error ? problem.message : 'The run could not be loaded.' };
  return data ?? { phase: 'loading' };
}

export function useApiRunDetails(runId: string | null, shown = true): RunDetailsStore {
  const { data, problem, refresh } = useLiveData(loadRun, { of: runId, paused: !shown, isFinal: isFinished });

  const answer = useCallback(
    async (sessionId: string, question: number, text: string) => {
      try {
        await api.reply(sessionId, question, text, []);
      } finally {
        await refresh();
      }
    },
    [refresh],
  );

  const approve = useCallback(
    async (id: string, sessionId: string) => {
      try {
        await api.approve(id, sessionId);
      } finally {
        await refresh();
      }
    },
    [refresh],
  );

  return { load: loadOf(data, problem), approve, answer };
}
