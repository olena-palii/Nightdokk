import type { EffortLevel } from '@/domain/effort';
import type { runModels, StageId } from '@/domain/types';

export type StageConfigId = 'orchestrator' | StageId;
export type StageModelId = keyof typeof runModels;

export interface StageLimits {
  maxRounds?: number;
  maxStarts?: number;
  maxMinutes?: number;
  maxTokens?: number;
}

export interface StageStepConfig {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
  model: StageModelId;
  effort: EffortLevel;
  agent: string;
  skills: string[];
  limits?: StageLimits;
}

export interface CheckScript {
  id: string;
  name: string;
  command: string;
  enabled: boolean;
}

export interface StageVersionEntry {
  instructions: string;
  limits?: StageLimits;
  steps: StageStepConfig[];
  scripts?: CheckScript[];
}

export interface StageDefinition {
  id: StageConfigId;
  name: string;
  kind: 'orchestrator' | 'stage' | 'checks';
  summary: string;
  enabled: boolean;
  main: number;
  versions: StageVersionEntry[];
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
