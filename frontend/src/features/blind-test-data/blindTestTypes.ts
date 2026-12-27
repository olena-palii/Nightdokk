import type { EffortLevel } from '@/domain/effort';
import type { RunModelId } from '@/domain/types';
import type { OrchestratorProfile } from '@/features/orchestrator-profiles/profiles';
import type { StageLimits, StageModelId } from '@/features/stage-config/stageData';

export const BLIND_OPTION_KEYS = ['A', 'B', 'C', 'D'] as const;
export type BlindOptionKey = (typeof BLIND_OPTION_KEYS)[number];

export interface AgentVariant {
  kind: 'job';
  id: string;
  label: string;
  model: StageModelId;
  effort: EffortLevel;
  agent: string;
  skills: string[];
  limits?: StageLimits;
}

export type BlindVariantConfig =
  | AgentVariant
  | {
      kind: 'orchestrator';
      id: string;
      label: string;
      profile: OrchestratorProfile;
    };

export interface BlindOptionResult {
  optionKey: BlindOptionKey;
  variantId: string;
  runId: string;
  summary: string;
  output: string;
  diffStats: string;
  checksPassed: string;
  tokens: number;
  elapsedSec: number;
  modelVersions: Readonly<Partial<Record<RunModelId, string>>>;
}

export interface BlindRound {
  roundNumber: number;
  prompt: string;
  status: 'running' | 'done';
  options: BlindOptionResult[];
  pickedOption: BlindOptionKey | null;
  note?: string;
}

export type BlindTestStatus = 'running' | 'ready' | 'completed';

export interface BlindTest {
  id: string;
  title: string;
  taskPrompt: string | null;
  projectId: string;
  createdAt: string;
  totalRounds: number;
  status: BlindTestStatus;
  variants: BlindVariantConfig[];
  rounds: BlindRound[];
}

export interface CreateBlindTestInput {
  title: string;
  task: { kind: 'shared'; prompt: string } | { kind: 'per_round'; prompts: string[] };
  projectId: string;
  totalRounds: number;
  variants: BlindVariantConfig[];
}
