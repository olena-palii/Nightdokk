import type { NewRunIssue, RunIssue, RunIssueDecision } from '@/domain/runIssues';
import { createSlice } from './createSlice';

export type { NewRunIssue, RunIssueDecision };

export type RunIssuesLoad =
  | { phase: 'loading' }
  | { phase: 'failed'; message: string }
  | { phase: 'found'; issues: readonly RunIssue[]; refreshError: string | null };

export interface RunIssuesStore {
  load: RunIssuesLoad;
  retry: () => void;
  add: (issue: NewRunIssue) => Promise<void>;
  decide: (issueId: string, decision: RunIssueDecision) => Promise<void>;
}

export const [useRunIssuesStore, provideRunIssues] = createSlice<RunIssuesStore>('run issues');
