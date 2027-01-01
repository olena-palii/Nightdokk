import { STAGE_LABELS } from './stages';
import type { RunStep } from './types';

export const loadResources = ['cpu', 'memoryGb'] as const;
export type LoadResource = (typeof loadResources)[number];
export type ContainerCeiling = Record<LoadResource, number>;
export type ContainerLoad = Record<LoadResource, number | null>;

export interface StepLoad {
  stepId: string;
  peak: ContainerLoad;
  current: ContainerLoad | null;
}

export interface LoadPeak {
  value: number | null;
  stepId: string | null;
}

export interface RunLoad {
  ceiling: ContainerCeiling;
  current: (ContainerLoad & { stepId: string }) | null;
  peak: Record<LoadResource, LoadPeak>;
}

const UNITS: Record<LoadResource, string> = { cpu: 'CPU', memoryGb: 'GB' };
const NEAR_CEILING = 0.9;

function peakOf(resource: LoadResource, steps: readonly StepLoad[]): LoadPeak {
  let highest: LoadPeak = { value: null, stepId: null };
  for (const { stepId, peak, current } of steps) {
    for (const value of [peak[resource], current?.[resource] ?? null]) {
      if (value !== null && (highest.value === null || value > highest.value)) highest = { value, stepId };
    }
  }
  return highest;
}

export function summarizeLoad(ceiling: ContainerCeiling, steps: readonly StepLoad[]): RunLoad | null {
  if (steps.length === 0) return null;
  const working = [...steps].reverse().find((step) => step.current);
  return {
    ceiling,
    current: working?.current ? { stepId: working.stepId, ...working.current } : null,
    peak: { cpu: peakOf('cpu', steps), memoryGb: peakOf('memoryGb', steps) },
  };
}

export function loadShare(value: number, ceiling: number): number {
  return Math.max(0, Math.min(100, (value / ceiling) * 100));
}

export function isNearCeiling(value: number, ceiling: number): boolean {
  return value / ceiling >= NEAR_CEILING;
}

export function usageTone(share: number): 'accent' | 'warn' | 'danger' {
  if (share >= 85) return 'danger';
  return share >= 65 ? 'warn' : 'accent';
}

export function formatLoad(resource: LoadResource, value: number | null, ceiling: ContainerCeiling): string {
  if (value === null) return 'Not measured';
  return `${value.toFixed(1)} of ${String(ceiling[resource])} ${UNITS[resource]}`;
}

export function stepPlace({ stage, agent, label }: Pick<RunStep, 'stage' | 'agent' | 'label'>): string {
  const who = agent ?? label;
  return stage ? `${STAGE_LABELS[stage].label} · ${who}` : who;
}
