import type { EffortLevel } from '@/domain/effort';
import type { ProviderId, RunModelId } from '@/domain/types';

export const COHORT_GATES = ['checks', 'agent_review'] as const;
export type CohortGate = (typeof COHORT_GATES)[number];

export interface CohortFilter {
  provider: ProviderId | 'all';
  model: RunModelId | 'all';
  modelVersion: string;
  effort: EffortLevel | 'all';
  kind: 'all' | 'orchestrator' | 'job';
  workflow: string;
  definition: string;
  passedGate: CohortGate | 'all';
  tag: string;
}

export const EMPTY_COHORT_FILTER: CohortFilter = {
  provider: 'all',
  model: 'all',
  modelVersion: 'all',
  effort: 'all',
  kind: 'all',
  workflow: 'all',
  definition: 'all',
  passedGate: 'all',
  tag: 'all',
};

export interface CohortPair {
  a: CohortFilter;
  b: CohortFilter;
}

export const PROVIDER_PAIR: CohortPair = {
  a: { ...EMPTY_COHORT_FILTER, provider: 'claude' },
  b: { ...EMPTY_COHORT_FILTER, provider: 'codex' },
};
