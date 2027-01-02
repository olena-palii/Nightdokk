import { runModels } from '@/domain/types';
import { formatStageLimits, type StageDefinition, type StageStepConfig, type StageVersionEntry } from '@/features/stage-config/stageData';
import { mainVersion, type OrchestratorProfile } from './profiles';

const stepSettings = (step: StageStepConfig) => [
  runModels[step.model].name,
  `${step.effort} effort`,
  step.fallback ? `fallback ${runModels[step.fallback.model].name} ${step.fallback.effort}` : 'no fallback',
  step.agent,
  [...step.skills].sort().join(' + ') || 'no skills',
  formatStageLimits(step.limits) ?? 'no limit',
  step.areas?.join(' + ') ?? 'any area',
  step.sizes?.join(' + ') ?? 'any size',
];

function settingChanges(before: StageStepConfig, step: StageStepConfig): string {
  const next = stepSettings(step);
  return stepSettings(before)
    .flatMap((value, index) => (value === next[index] ? [] : [`${value} → ${next[index] ?? ''}`]))
    .join(', ');
}

const stepPlace = (stage: StageDefinition, step: StageStepConfig) =>
  step.name === stage.name ? stage.name : `${stage.name} › ${step.name}`;

function stepChanges(stage: StageDefinition, base: readonly StageStepConfig[], next: readonly StageStepConfig[]): string[] {
  const changes: string[] = [];
  for (const step of next) {
    const before = base.find((item) => item.id === step.id);
    const where = stepPlace(stage, step);
    if (!before) changes.push(`${where}: new step`);
    else if (before.enabled !== step.enabled) changes.push(`${where}: turned ${step.enabled ? 'on' : 'off'}`);
    else if (settingChanges(before, step)) changes.push(`${where}: ${settingChanges(before, step)}`);
  }
  for (const step of base) {
    if (!next.some((item) => item.id === step.id)) changes.push(`${stepPlace(stage, step)}: removed`);
  }
  return changes;
}

function stageChanged(pair: { before: StageDefinition; stage: StageDefinition }, from: StageVersionEntry, to: StageVersionEntry): string[] {
  const { before, stage } = pair;
  const changes: string[] = [];
  if (before.enabled !== stage.enabled) changes.push(`${stage.name}: turned ${stage.enabled ? 'on' : 'off'}`);
  if (before.main !== stage.main) changes.push(`${stage.name}: v${String(before.main)} → v${String(stage.main)}`);
  if (formatStageLimits(from.limits) !== formatStageLimits(to.limits)) {
    const what = stage.kind === 'work' ? 'Run limits:' : `${stage.name}: limits`;
    changes.push(`${what} ${formatStageLimits(from.limits) ?? 'none'} → ${formatStageLimits(to.limits) ?? 'none'}`);
  }
  if (from.instructions !== to.instructions) changes.push(`${stage.name}: instructions rewritten`);
  return changes;
}

export function profileChanges(base: OrchestratorProfile, next: OrchestratorProfile): string[] {
  return next.stages.flatMap((stage) => {
    const before = base.stages.find((item) => item.id === stage.id);
    if (!before) return [];
    const from = mainVersion(before);
    const to = mainVersion(stage);
    return [...stepChanges(stage, from.steps, to.steps), ...stageChanged({ before, stage }, from, to)];
  });
}
