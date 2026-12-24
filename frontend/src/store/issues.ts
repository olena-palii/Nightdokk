import type { IssueRecord } from '@/domain/types';
import { createSlice } from './createSlice';

export interface IssuesStore {
  issues: IssueRecord[];
  linkIssueTask: (issueId: string, taskKey: string) => string | null;
  unlinkIssueTask: (issueId: string, taskId: string) => void;
  addRunIssue: (runId: string, input: Pick<IssueRecord, 'title' | 'severity' | 'tags'>) => void;
  addIssue: (input: Pick<IssueRecord, 'projectId' | 'title' | 'severity' | 'tags'>) => string;
  updateIssue: (id: string, input: Pick<IssueRecord, 'projectId' | 'title' | 'severity' | 'state' | 'tags'>) => void;
}

export const [useIssuesStore, provideIssues] = createSlice<IssuesStore>('issues');
