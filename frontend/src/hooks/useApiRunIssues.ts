import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { api } from '@/api/client';
import type { NewRunIssue, RunIssueDecision, RunIssuesLoad, RunIssuesStore } from '@/store/runIssues';

type Issues = Extract<RunIssuesLoad, { phase: 'found' }>['issues'];
type Loaded = { runId: string; issues: Issues | null; error: string | null };

function describe(error: unknown) {
  return error instanceof Error ? error.message : 'The issues could not be loaded.';
}

function upsert(issues: Issues, issue: Issues[number]): Issues {
  return issues.some((known) => known.id === issue.id)
    ? issues.map((known) => (known.id === issue.id ? issue : known))
    : [...issues, issue];
}

export function useApiRunIssues(runId: string | null): RunIssuesStore {
  const [reloads, reload] = useReducer((count: number) => count + 1, 0);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const writes = useRef(0);

  useEffect(() => {
    if (runId === null) return undefined;
    let left = false;
    const started = writes.current;
    const current = () => !left && writes.current === started;
    api.runIssues(runId).then(
      (issues) => {
        if (current()) setLoaded({ runId, issues, error: null });
      },
      (error: unknown) => {
        if (current()) setLoaded((was) => ({ runId, issues: was?.runId === runId ? was.issues : null, error: describe(error) }));
      },
    );
    return () => {
      left = true;
    };
  }, [runId, reloads]);

  const keep = useCallback(
    (issue: Issues[number]) => {
      writes.current += 1;
      setLoaded((was) => (was?.runId === runId && was.issues !== null ? { ...was, issues: upsert(was.issues, issue) } : was));
      reload();
    },
    [runId],
  );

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

  let load: RunIssuesLoad = { phase: 'loading' };
  if (loaded?.runId === runId) {
    if (loaded.issues !== null) load = { phase: 'found', issues: loaded.issues, refreshError: loaded.error };
    else if (loaded.error !== null) load = { phase: 'failed', message: loaded.error };
  }
  return { load, retry: reload, add, decide };
}
