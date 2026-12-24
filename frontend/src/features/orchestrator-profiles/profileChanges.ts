import { runModels } from '@/domain/types';
import { formatStageLimits, type StageDefinition, type StageStepConfig, type StageVersionEntry } from '@/features/stage-config/stageData';
import { mainVersion, managerSettings, type OrchestratorProfile } from './profiles';

const stepSettings = (step: StageStepConfig) => [
  runModels[step.model].name,
  `${step.effort} effort`,
  step.agent,
  [...step.skills].sort().join(' + ') || 'no skills',
  formatStageLimits(step.limits) ?? 'no limit',
];

function settingChanges(before: StageStepConfig, step: StageStepConfig): string {
  const next = stepSettings(step);
  return stepSettings(before)
    .flatMap((value, index) => (value === next[index] ? [] : [`${value} → ${next[index] ?? ''}`]))
    .join(', ');
}

interface Part {
  id: string;
  name: string;
  enabled: boolean;
}

function partChanges<T extends Part>(
  stage: StageDefinition,
  lists: { base: readonly T[]; next: readonly T[] },
  words: { added: string; settings: (before: T, part: T) => string },
): string[] {
  const { base, next } = lists;
  const changes: string[] = [];
  for (const part of next) {
    const before = base.find((item) => item.id === part.id);
    const where = `${stage.name} › ${part.name}`;
    if (!before) changes.push(`${where}: ${words.added}`);
    else if (before.enabled !== part.enabled) changes.push(`${where}: turned ${part.enabled ? 'on' : 'off'}`);
    else if (words.settings(before, part)) changes.push(`${where}: ${words.settings(before, part)}`);
  }
  for (const part of base) {
    if (!next.some((item) => item.id === part.id)) changes.push(`${stage.name} › ${part.name}: removed`);
  }
  return changes;
}

function partsChanged(stage: StageDefinition, from: StageVersionEntry, to: StageVersionEntry): string[] {
  return [
    ...partChanges(stage, { base: from.steps, next: to.steps }, { added: 'new step', settings: settingChanges }),
    ...partChanges(stage, { base: from.scripts ?? [], next: to.scripts ?? [] }, { added: 'new script', settings: () => '' }),
  ];
}

function stageChanged(pair: { before: StageDefinition; stage: StageDefinition }, from: StageVersionEntry, to: StageVersionEntry): string[] {
  const { before, stage } = pair;
  const changes: string[] = [];
  if (before.enabled !== stage.enabled) changes.push(`${stage.name}: turned ${stage.enabled ? 'on' : 'off'}`);
  if (before.main !== stage.main) changes.push(`${stage.name}: v${String(before.main)} → v${String(stage.main)}`);
  if (formatStageLimits(from.limits) !== formatStageLimits(to.limits)) {
    const what = stage.kind === 'orchestrator' ? 'Run limits:' : `${stage.name}: limits`;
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
    return [...partsChanged(stage, from, to), ...stageChanged({ before, stage }, from, to)];
  });
}

export function profileFacts(profile: OrchestratorProfile) {
  const coordinator = managerSettings(profile);
  const steps = profile.stages
    .filter((stage) => stage.id !== 'orchestrator')
    .flatMap((stage) => mainVersion(stage).steps.map((step) => stage.enabled && step.enabled));
  return {
    coordinator: `${runModels[coordinator.model].name} · ${coordinator.effort}`,
    steps: `${String(steps.filter(Boolean).length)} of ${String(steps.length)} steps on`,
    limits: formatStageLimits(coordinator.limits) ?? 'no limits',
  };
}
