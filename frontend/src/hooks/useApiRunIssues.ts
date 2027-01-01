import { useCallback } from 'react';
import { api, NoAnswerError } from '@/api/client';
import type { NewRunIssue, RunIssueDecision, RunIssuesLoad, RunIssuesStore } from '@/store/runIssues';
import { useLiveData } from './useLiveData';

type Issues = Extract<RunIssuesLoad, { phase: 'found' }>['issues'];

const loadIssues = (signal: AbortSignal, runId: string): Promise<Issues> => api.runIssues(runId, signal);

function describe(error: unknown) {
  return error instanceof Error ? error.message : 'The issues could not be loaded.';
}

function upsert(issues: Issues, issue: Issues[number]): Issues {
  return issues.some((known) => known.id === issue.id)
    ? issues.map((known) => (known.id === issue.id ? issue : known))
    : [...issues, issue];
}

function loadOf(issues: Issues | null, problem: unknown): RunIssuesLoad {
  const error = problem === null || problem instanceof NoAnswerError ? null : describe(problem);
  if (issues !== null) return { phase: 'found', issues, refreshError: error };
  return error === null ? { phase: 'loading' } : { phase: 'failed', message: error };
}

export function useApiRunIssues(runId: string | null): RunIssuesStore {
  const { data, problem, change, readAgain } = useLiveData(loadIssues, { of: runId, everyMs: null });

  const keep = useCallback((issue: Issues[number]) => change((issues) => (issues === null ? null : upsert(issues, issue))), [change]);

  const add = useCallback(
    async (issue: NewRunIssue) => {
      if (runId === null) return;
      keep(await api.addIssue(runId, { ...issue, tags: [...issue.tags] }));
    },
    [runId, keep],
  );

  const decide = useCallback(
    async (issueId: string, decision: RunIssueDecision) => {
      keep(await api.decideIssue(issueId, decision));
    },
    [keep],
  );

  return { load: loadOf(data, problem), retry: readAgain, add, decide };
}
