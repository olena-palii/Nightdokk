import type { EffortLevel } from '@/domain/effort';
import type { RunLimits, RunModelId } from '@/domain/types';
import type { OrchestratorProfile } from '@/features/orchestrator-profiles/profiles';

export type NewRunInput = {
  projectId: string;
  prompt: string;
  files: readonly File[];
  base: string;
  limits: RunLimits;
  profile: OrchestratorProfile;
} & ({ kind: 'job'; model: RunModelId; effort: EffortLevel } | { kind: 'orchestrator' });
