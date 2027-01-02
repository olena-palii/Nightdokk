import type { EffortLevel } from '@/domain/effort';
import { nearestEffort, type ModelChoice } from '@/domain/models';
import { runModels, type RunModelId, type RunStep, type StageId } from '@/domain/types';
import type { StageDefinition, StageStepConfig, StageVersionEntry } from '@/features/stage-config/stageData';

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

export function frozenProfile(profile: OrchestratorProfile, defaultModel: RunModelId): OrchestratorProfile {
  const freeze = (entry: StageVersionEntry): StageVersionEntry => ({
    ...entry,
    steps: entry.steps.map((step) =>
      step.model === 'default'
        ? { ...step, model: defaultModel, effort: nearestEffort(step.effort, runModels[defaultModel].efforts) }
        : step,
    ),
  });
  return { ...profile, stages: profile.stages.map((stage) => ({ ...stage, versions: stage.versions.map(freeze) })) };
}

function onModel(choice: ModelChoice, effort: EffortLevel, defaultModel: RunModelId) {
  const model = choice === 'default' ? defaultModel : choice;
  return { model, effort: nearestEffort(effort, runModels[model].efforts), ...(choice === 'default' && { onDefault: true as const }) };
}

function plannedStep(step: StageStepConfig, stage: StageId, defaultModel: RunModelId): RunStep {
  return {
    id: step.id,
    stage,
    label: step.name,
    ...onModel(step.model, step.effort, defaultModel),
    modelVersion: null,
    agent: step.agent,
    reviewer: stage === 'review' ? step.id : undefined,
    state: 'pending',
    attempts: 0,
    minutes: 0,
    tokens: 0,
    costUsd: null,
  };
}

export function profilePlan(profile: OrchestratorProfile, skipped: readonly StageId[], defaultModel: RunModelId) {
  const steps: RunStep[] = [];
  const skippedStages: StageId[] = [];
  for (const stage of profile.stages) {
    const enabled = mainVersion(stage).steps.filter((step) => step.enabled);
    if (!stage.enabled || skipped.includes(stage.id) || enabled.length === 0) skippedStages.push(stage.id);
    else steps.push(...enabled.map((step) => plannedStep(step, stage.id, defaultModel)));
  }
  const work = workSettings(profile);
  const { model, effort } = onModel(work.model, work.effort, defaultModel);
  const stage: StageId = steps[0]?.stage ?? 'review';
  return { profile: profile.name, workflow: profile.name, model, modelVersion: null, effort, steps, skippedStages, stage };
}
