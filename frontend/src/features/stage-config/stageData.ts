import type { ChangeSize } from '@/domain/changeSizes';
import type { ProjectArea } from '@/domain/projectAreas';
import type { EffortLevel } from '@/domain/effort';
import type { runModels, StageId } from '@/domain/types';

export type StageConfigId = StageId;
export type StageModelId = keyof typeof runModels;

export interface StageLimits {
  maxRounds?: number;
  maxStarts?: number;
  maxMinutes?: number;
  maxTokens?: number;
}

export interface ModelPick {
  model: StageModelId;
  effort: EffortLevel;
}

export interface StageStepConfig {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
  model: StageModelId;
  effort: EffortLevel;
  fallback?: ModelPick;
  agent: string;
  skills: string[];
  limits?: StageLimits;
  areas?: ProjectArea[];
  sizes?: ChangeSize[];
}

export interface StageVersionEntry {
  instructions: string;
  limits?: StageLimits;
  steps: StageStepConfig[];
}

export interface StageDefinition {
  id: StageConfigId;
  name: string;
  kind: 'work' | 'stage';
  summary: string;
  enabled: boolean;
  main: number;
  versions: StageVersionEntry[];
}

export function shownVersion(version: string | undefined, main: number, total: number): number {
  const parsed = Number(/^v(\d+)$/.exec(version ?? '')?.[1] ?? main);
  return parsed >= 1 && parsed <= total ? parsed : main;
}

export function hasOneAgent(kind: StageDefinition['kind']): boolean {
  return kind === 'work';
}

export function formatStageLimits(limits?: StageLimits): string | null {
  if (!limits) return null;
  const parts: string[] = [];
  if (limits.maxRounds) parts.push(`${String(limits.maxRounds)} rounds`);
  if (limits.maxStarts) parts.push(`${String(limits.maxStarts)} ${limits.maxStarts === 1 ? 'start' : 'starts'}`);
  if (limits.maxMinutes) parts.push(`${String(limits.maxMinutes)}m`);
  if (limits.maxTokens) parts.push(`${String(Math.round(limits.maxTokens / 1000))}k tok`);
  return parts.length > 0 ? parts.join(' · ') : null;
}
