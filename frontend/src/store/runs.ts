import type { ChoiceKey, Run, StreamEvent } from '@/domain/types';
import type { NewRunInput } from '@/features/new-run/newRunTypes';
import { createSlice } from './createSlice';

export type PrDecision = { kind: 'approved' } | { kind: 'changes_requested'; comment: string };

export interface RunsStore {
  runs: Run[];
  agentSessions: readonly Run[];
  selectReportOption: (runId: string, index: number, option: ChoiceKey) => void;
  messageRun: (runId: string, text: string, files: readonly File[], interrupt: boolean) => void;
  changeMessage: (runId: string, message: StreamEvent, text: string | null) => void;
  replyToRun: (runId: string, reply: string, files?: readonly File[]) => void;
  approvePlan: (runId: string) => void;
  requestPlanChange: (runId: string) => void;
  decideToolCall: (runId: string, callId: string, approved: boolean, reason?: string) => void;
  decidePr: (runId: string, decision: PrDecision) => void;
  startRun: (input: NewRunInput) => string;
  cancelRun: (runId: string) => void;
  archiveRun: (runId: string) => void;
  pauseRun: (runId: string) => void;
  resumeRun: (runId: string) => void;
  continueRun: (runId: string) => void;
  addRunTag: (runId: string, tag: string) => void;
  removeRunTag: (runId: string, tag: string) => void;
}

export const [useRunsStore, provideRuns] = createSlice<RunsStore>('runs');
