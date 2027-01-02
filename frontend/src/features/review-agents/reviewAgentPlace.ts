import { hasOneAgent, shownVersion, type StageDefinition, type StageStepConfig } from '@/features/stage-config/stageData';

export interface ReviewAgentPlace {
  stage: StageDefinition;
  step: StageStepConfig;
  shown: number;
}

export function findReviewAgent(
  stages: readonly StageDefinition[],
  stepId: string | null,
  version: string | undefined,
): ReviewAgentPlace | null {
  for (const stage of stages) {
    if (hasOneAgent(stage.kind)) continue;
    const shown = shownVersion(version, stage.main, stage.versions.length);
    const step = stage.versions[shown - 1]?.steps.find((item) => item.id === stepId);
    if (step) return { stage, step, shown };
  }
  return null;
}

export function withStep({ stage, shown }: ReviewAgentPlace, next: StageStepConfig): StageDefinition {
  const versions = stage.versions.map((entry, index) =>
    index === shown - 1 ? { ...entry, steps: entry.steps.map((step) => (step.id === next.id ? next : step)) } : entry,
  );
  return { ...stage, versions };
}
