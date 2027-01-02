import type { Run } from './types';

export const DEFAULT_RUNS_AT_ONCE = 6;
const RUN_MEMORY_GB = 2;

export interface ServerLoad {
  runsAtOnce: number;
  freeMemoryGb: number;
}

const isRun = (run: Run) => run.kind === 'orchestrator' && !run.agentOf;

const works = (run: Run) => isRun(run) && (run.status.state === 'running' || run.status.state === 'provisioning');

const waits = (run: Run) => isRun(run) && run.status.state === 'queued' && !run.planning && !run.archived;

const queuedFor = ({ queuedMinAgo = 0 }: Run) => queuedMinAgo;

const inQueue = (runs: readonly Run[]) => runs.filter(waits).sort((one, other) => queuedFor(other) - queuedFor(one));

const memoryText = ({ freeMemoryGb }: ServerLoad) => `${String(freeMemoryGb)} GB free, ${String(RUN_MEMORY_GB)} GB needed`;

function firstWaits(working: number, server: ServerLoad): string | null {
  const { runsAtOnce, freeMemoryGb } = server;
  if (working >= runsAtOnce) {
    const count = working === runsAtOnce ? `${String(working)} of ${String(runsAtOnce)} runs work` : null;
    return `Waits for a place: ${count ?? `${String(working)} runs work, ${String(runsAtOnce)} at once`}`;
  }
  return freeMemoryGb < RUN_MEMORY_GB ? `Waits for memory: ${memoryText(server)}` : null;
}

export function withQueueReasons(runs: readonly Run[], server: ServerLoad, nameOf: (run: Run) => string): Run[] {
  const [first, ...rest] = inQueue(runs);
  const head = first && firstWaits(runs.filter(works).length, server);
  if (!first || !head) return [...runs];
  const behind = `Waits behind ${nameOf(first)}`;
  const reasons = new Map([[first.id, head], ...rest.map((run) => [run.id, behind] as const)]);
  return runs.map((run) => {
    const now = reasons.get(run.id);
    return now === undefined ? run : { ...run, now };
  });
}

export function memoryTakenText(runs: readonly Run[], server: ServerLoad): string | null {
  if (server.freeMemoryGb >= RUN_MEMORY_GB || runs.some(works) || !runs.some(waits)) return null;
  return `Nothing can start: another program uses the memory. ${memoryText(server)}.`;
}
