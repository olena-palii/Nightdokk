import { useCallback, useMemo, useState } from 'react';
import { findByKey } from '@/domain/keys';
import { issueLinkRefusal } from '@/domain/issueLinks';
import { addToListOf, removeFromListOf } from '@/domain/lists';
import { NOW, TODAY } from '@/domain/today';
import type { Board, BoardTask, IssueRecord, Run, Story } from '@/domain/types';
import { INITIAL_ISSUES } from '@/mocks/issues';
import type { IssuesStore } from '@/store/issues';
import type { Setter } from './setter';
import { useProjectOfTask } from './useProjectOfTask';

interface IssueSources {
  runs: readonly Run[];
  boards: readonly Board[];
  stories: readonly Story[];
  tasks: readonly BoardTask[];
  nextKey: (projectId: string) => string;
}

function useIssueActions({
  runs,
  boards,
  stories,
  tasks,
  issues,
  nextKey,
  setIssues,
}: IssueSources & { issues: readonly IssueRecord[]; setIssues: Setter<IssueRecord[]> }) {
  const projectOfTask = useProjectOfTask(stories, boards);

  const linkIssueTask = useCallback(
    (issueId: string, taskKey: string): string | null => {
      const issue = issues.find((item) => item.id === issueId);
      if (!issue) throw new Error(`Unknown issue ${issueId}`);
      const task = findByKey(tasks, taskKey);
      const refusal = issueLinkRefusal(issue, taskKey, task, projectOfTask);
      if (refusal || !task) return refusal;
      setIssues((previous) => addToListOf(previous, issueId, 'taskIds', task.id));
      return null;
    },
    [issues, projectOfTask, setIssues, tasks],
  );

  const unlinkIssueTask = useCallback(
    (issueId: string, taskId: string) => setIssues((previous) => removeFromListOf(previous, issueId, 'taskIds', taskId)),
    [setIssues],
  );

  const addRunIssue = useCallback(
    (runId: string, input: Pick<IssueRecord, 'title' | 'severity' | 'tags'>) => {
      const run = runs.find((item) => item.id === runId);
      if (!run) return;
      const key = nextKey(run.projectId);
      setIssues((previous) => [
        {
          ...input,
          id: `iss-${String(Date.now())}`,
          key,
          source: 'review',
          projectId: run.projectId,
          runId,
          date: TODAY,
          time: NOW,
          state: 'open',
          taskIds: [],
        },
        ...previous,
      ]);
    },
    [nextKey, runs, setIssues],
  );

  const addIssue = useCallback(
    (input: Pick<IssueRecord, 'projectId' | 'title' | 'severity' | 'tags'>): string => {
      const id = `iss-${String(Date.now())}`;
      const key = nextKey(input.projectId);
      setIssues((previous) => [
        {
          ...input,
          id,
          key,
          source: 'review',
          runId: null,
          date: TODAY,
          time: NOW,
          state: 'open',
          taskIds: [],
        },
        ...previous,
      ]);
      return id;
    },
    [nextKey, setIssues],
  );

  const updateIssue = useCallback(
    (id: string, input: Pick<IssueRecord, 'projectId' | 'title' | 'severity' | 'state' | 'tags'>) => {
      const current = issues.find((item) => item.id === id);
      if (!current) return;
      const moved = current.projectId === input.projectId ? {} : { key: nextKey(input.projectId), taskIds: [] };
      setIssues((previous) => previous.map((item) => (item.id === id ? { ...item, ...input, ...moved } : item)));
    },
    [issues, nextKey, setIssues],
  );

  return useMemo(
    () => ({ linkIssueTask, unlinkIssueTask, addRunIssue, addIssue, updateIssue }),
    [linkIssueTask, unlinkIssueTask, addRunIssue, addIssue, updateIssue],
  );
}

export function useMockIssues(sources: IssueSources) {
  const [issues, setIssues] = useState<IssueRecord[]>(INITIAL_ISSUES);
  const actions = useIssueActions({ ...sources, issues, setIssues });
  const store = useMemo<IssuesStore>(() => ({ issues, ...actions }), [issues, actions]);
  return { store, setIssues };
}
