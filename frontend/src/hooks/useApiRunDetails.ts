import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from '@/api/client';
import type { RunDetailsLoad, RunDetailsStore } from '@/store/runDetails';

const POLL_MS = 5000;

type StepReason = Extract<RunDetailsLoad, { phase: 'found' }>['steps'][number]['reason'];

type ApiSession = Awaited<ReturnType<typeof api.session>>;

function stepReason(session: Pick<ApiSession, 'state' | 'error_message' | 'paused_limit' | 'recovery'>): StepReason {
  if (session.paused_limit !== null) {
    const { resume_at } = session.paused_limit;
    const { problem } = session.recovery;
    if (problem === null) return { kind: 'usage_limit', resume_at };
    return problem.kind === 'node_unavailable' ? { kind: problem.kind } : { kind: problem.kind, resume_at, error: problem.error };
  }
  return session.state === 'failed' ? { kind: 'session_failed', error: session.error_message } : null;
}

async function read(runId: string): Promise<RunDetailsLoad> {
  const run = await api.run(runId);
  if (run.kind !== 'workflow') return { phase: 'missing' };
  const steps = await Promise.all(
    run.steps.map(async (effort) => {
      const session = await api.session(effort.session_id);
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
  return { phase: 'found', run, steps, offline: false };
}

function failed(error: unknown, previous: RunDetailsLoad): RunDetailsLoad {
  if (error instanceof ApiError && error.status === 404) return { phase: 'missing' };
  if (previous.phase === 'found') return { ...previous, offline: true };
  return { phase: 'failed', message: error instanceof Error ? error.message : 'The run could not be loaded.' };
}

export function useApiRunDetails(runId: string | null): RunDetailsStore {
  const [loaded, setLoaded] = useState<{ runId: string; load: RunDetailsLoad } | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (runId === null) return undefined;
    let left = false;
    let pending = false;
    let timer = 0;
    const fetchOnce = () => {
      if (pending) return;
      pending = true;
      void read(runId)
        .then(
          (load) => {
            if (left) return;
            setLoaded({ runId, load });
            if (load.phase === 'found' && load.run.finished_at !== null) window.clearInterval(timer);
          },
          (error: unknown) => {
            if (!left)
              setLoaded((previous) => ({ runId, load: failed(error, previous?.runId === runId ? previous.load : { phase: 'loading' }) }));
          },
        )
        .finally(() => {
          pending = false;
        });
    };
    fetchOnce();
    timer = window.setInterval(fetchOnce, POLL_MS);
    return () => {
      left = true;
      window.clearInterval(timer);
    };
  }, [runId, tick]);

  const answer = useCallback(async (sessionId: string, question: number, text: string) => {
    await api.reply(sessionId, question, text, []);
    setTick((count) => count + 1);
  }, []);

  const approve = useCallback(async (id: string, sessionId: string) => {
    try {
      await api.approve(id, sessionId);
    } finally {
      setTick((count) => count + 1);
    }
  }, []);

  return { load: loaded?.runId === runId ? loaded.load : { phase: 'loading' }, approve, answer };
}
