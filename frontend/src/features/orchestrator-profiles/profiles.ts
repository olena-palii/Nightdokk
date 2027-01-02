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

export function workSettings(profile: OrchestratorProfile) {
  const work = profile.stages.find((stage) => stage.id === 'work');
  if (!work) throw new Error('Missing Run agent');
  const entry = mainVersion(work);
  const step = entry.steps[0];
  if (!step) throw new Error('Missing Run agent');
  return { model: step.model, effort: step.effort, agent: step.agent, skills: step.skills, limits: entry.limits };
}

export function profilePlan(profile: OrchestratorProfile, skipped: readonly StageId[]) {
  const steps: RunStep[] = [];
  const skippedStages: StageId[] = [];
  for (const stage of profile.stages) {
    const enabled = mainVersion(stage).steps.filter((step) => step.enabled);
    if (!stage.enabled || skipped.includes(stage.id) || enabled.length === 0) {
      skippedStages.push(stage.id);
      continue;
    }
    for (const step of enabled) {
      steps.push({
        id: step.id,
        stage: stage.id,
        label: step.name,
        model: step.model,
        modelVersion: null,
        effort: step.effort,
        agent: step.agent,
        reviewer: stage.id === 'review' ? step.id : undefined,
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
    model: workSettings(profile).model,
    modelVersion: null,
    effort: workSettings(profile).effort,
    steps,
    skippedStages,
    stage,
  };
}
