import type { RunStep, StageId } from '@/domain/types';
import type { StageDefinition, StageVersionEntry } from '@/features/stage-config/stageData';

export interface OrchestratorProfile {
  name: string;
  stages: StageDefinition[];
}

export function mainVersion(stage: StageDefinition): StageVersionEntry {
  const entry = stage.versions[stage.main - 1];
  if (!entry) throw new Error(`Missing main version for ${stage.name}`);
  return entry;
}

export function managerSettings(profile: OrchestratorProfile) {
  const manager = profile.stages.find((stage) => stage.id === 'orchestrator');
  if (!manager) throw new Error('Missing Coordinator');
  const entry = mainVersion(manager);
  const step = entry.steps[0];
  if (!step) throw new Error('Missing coordinator agent');
  return { model: step.model, effort: step.effort, agent: step.agent, skills: step.skills, limits: entry.limits };
}

function hasWork(stage: StageDefinition): boolean {
  const { steps, scripts = [] } = mainVersion(stage);
  return (stage.kind === 'checks' ? scripts : steps).some((part) => part.enabled);
}

export function profilePlan(profile: OrchestratorProfile, skipped: readonly StageId[]) {
  const steps: RunStep[] = [];
  const skippedStages: StageId[] = [];
  for (const stage of profile.stages) {
    if (stage.id === 'orchestrator') continue;
    const enabled = mainVersion(stage).steps.filter((step) => step.enabled);
    if (!stage.enabled || skipped.includes(stage.id) || !hasWork(stage)) {
      skippedStages.push(stage.id);
      continue;
    }
    for (const step of enabled) {
      steps.push({
        id: step.id,
        stage: stage.id,
        label: step.name,
        model: step.model,
        effort: step.effort,
        agent: step.agent,
        state: 'pending',
        attempts: 0,
        minutes: 0,
        tokens: 0,
        costUsd: null,
      });
    }
  }
  const stage: StageId = steps[0]?.stage ?? 'review';
  return {
    profile: profile.name,
    workflow: profile.name,
    model: managerSettings(profile).model,
    effort: managerSettings(profile).effort,
    steps,
    skippedStages,
    stage,
  };
}
