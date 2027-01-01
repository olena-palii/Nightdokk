import type { OrchestratorRun } from '../core/run.ts';
import type { QueueHold } from '../core/starts.ts';

export interface RunActions {
  start(task: string, tags: readonly string[], key: string | null): Promise<OrchestratorRun>;
  approve(runId: string, sessionId: string): Promise<OrchestratorRun>;
  cancel(runId: string): Promise<OrchestratorRun>;
  queueHolds(nodeId: string): readonly QueueHold[];
  heldRuns(nodeId: string): ReadonlyMap<string, QueueHold>;
}

export interface CheckLogs {
  write(runId: string, commit: string, lines: Iterable<string>): Promise<void>;
  read(runId: string, commit: string): Promise<string | null>;
}

export interface LocalCheckRuns {
  isChecked(runId: string): boolean;
}
