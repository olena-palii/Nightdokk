import { summarizeLoad, type ContainerCeiling, type RunLoad, type StepLoad } from '@/domain/runLoad';
import type { Run, RunStep } from '@/domain/types';

export const CONTAINER_CEILING: ContainerCeiling = { cpu: 2, memoryGb: 4 };

function fraction(seed: string): number {
  let hash = 2166136261;
  for (const char of seed) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return (hash >>> 0) / 2 ** 32;
}

const tenths = (value: number) => Math.round(value * 10) / 10;
const between = (seed: string, low: number, high: number) => tenths(low + fraction(seed) * (high - low));

function stepLoad(run: Run, step: RunStep): StepLoad {
  const seed = `${run.id}/${step.id}`;
  const peak = { cpu: between(`${seed}/cpu`, 0.6, 1.9), memoryGb: between(`${seed}/memory`, 1.2, 3.8) };
  const working = run.status.state === 'running' && step.state === 'running';
  return {
    stepId: step.id,
    peak,
    current: working
      ? {
          cpu: tenths(peak.cpu * between(`${seed}/cpu-now`, 0.5, 1)),
          memoryGb: tenths(peak.memoryGb * between(`${seed}/memory-now`, 0.6, 1)),
        }
      : null,
  };
}

export function mockRunLoad(run: Run): RunLoad | null {
  if ((run.origin ?? 'nightdokk') !== 'nightdokk') return null;
  const reached = run.steps.filter((step) => step.attempts > 0);
  return summarizeLoad(
    CONTAINER_CEILING,
    reached.map((step) => stepLoad(run, step)),
  );
}
