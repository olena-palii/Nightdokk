import { isWorkingRun } from './format';
import type { AgentTab } from './route';
import type { Run } from './types';

export const isRequest = (run: Run) => isWorkingRun(run) && (run.status.state === 'waiting_input' || run.status.state === 'failed');

export const isReadyForYou = (run: Run) => isWorkingRun(run) && run.pr?.review === 'awaiting_you';

export function runTab(run: Run): Exclude<AgentTab, 'sessions'> {
  if (isRequest(run)) return 'requests';
  if (isReadyForYou(run)) return 'ready';
  return run.status.state === 'completed' || run.status.state === 'cancelled' ? 'done' : 'orchestrators';
}

export function demoEventRun(runs: readonly Run[], isProjectVisible: (projectId: string | null) => boolean): Run | undefined {
  const running = runs.filter((run) => isWorkingRun(run) && run.status.state === 'running');
  return running.find((run) => isProjectVisible(run.projectId)) ?? running[0];
}
