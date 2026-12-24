import { isFinished, stateLabel, type Connection, type ListedRun } from '@/domain/orchestratorRuns';
import { STAGE_STATES } from '@/domain/stages';
import { RunSignal } from '@/ui';

export function RunStateBadge({ run, connection }: { run: ListedRun; connection: Connection }) {
  const offline = connection === 'offline' && !isFinished(run);
  const state = run.state === 'completed' ? 'done' : STAGE_STATES[run.state].state;
  return <RunSignal state={offline ? 'not_started' : state} label={stateLabel(run, connection)} />;
}
