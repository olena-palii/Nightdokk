import { chanceOfLuck, oddsText, roundsForClearSweep } from '@/domain/blindConfidence';
import { effortLabel } from '@/domain/effort';
import { formatTokens } from '@/domain/format';
import { runModels, type RunModelId } from '@/domain/types';
import type { AgentVariant, BlindVariantConfig } from '@/features/blind-test-data/blindTestTypes';
import { frozenProfile, mainVersion, workSettings, type OrchestratorProfile } from '@/features/orchestrator-profiles/profiles';
import type { StageDefinition, StageLimits, StageStepConfig } from '@/features/stage-config/stageData';

type OrchestratorVariant = Extract<BlindVariantConfig, { kind: 'orchestrator' }>;

function list(words: readonly string[]): string {
  if (words.length < 2) return words.join('');
  return `${words.slice(0, -1).join(', ')} and ${words[words.length - 1] ?? ''}`;
}

function versionName(index: number): string {
  return `Version ${String(index + 1)}`;
}

function limitsKey(limits: StageLimits | undefined): string {
  return [limits?.maxRounds, limits?.maxMinutes, limits?.maxTokens].map((value) => value ?? 0).join('/');
}

const FIELDS: readonly { name: string; value: (variant: AgentVariant) => string }[] = [
  { name: 'model', value: (variant) => variant.model },
  { name: 'effort', value: (variant) => effortLabel(variant.effort) },
  { name: 'agent', value: (variant) => variant.agent },
  { name: 'skills', value: (variant) => [...variant.skills].sort().join(',') },
  { name: 'limits', value: (variant) => limitsKey(variant.limits) },
];

function stepKey(step: StageStepConfig): string {
  const { model, effort, agent, skills, limits, areas, sizes } = step;
  return [model, effort, agent, [...skills].sort().join(','), limitsKey(limits), areas?.join(','), sizes?.join(',')].join('|');
}

function activeSteps(stage: StageDefinition): StageStepConfig[] {
  const steps = mainVersion(stage).steps;
  return stage.enabled ? steps.filter((step) => step.enabled) : [];
}

function stageKey(stage: StageDefinition): string {
  const steps = activeSteps(stage);
  if (steps.length === 0) return 'off';
  const version = mainVersion(stage);
  return JSON.stringify([version.instructions, limitsKey(version.limits), steps.map(stepKey)]);
}

function profileKey(profile: OrchestratorProfile): string {
  return JSON.stringify(profile.stages.map((stage) => [stage.id, stageKey(stage)]));
}

function setupKey(variant: BlindVariantConfig): string {
  if (variant.kind === 'orchestrator') return profileKey(variant.profile);
  return JSON.stringify(FIELDS.map((field) => field.value(variant)));
}

function repeatedSetups(variants: readonly BlindVariantConfig[]): string[] {
  const groups = new Map<string, string[]>();
  variants.forEach((variant, index) => {
    const key = setupKey(variant);
    groups.set(key, [...(groups.get(key) ?? []), versionName(index)]);
  });
  return [...groups.values()]
    .filter((names) => names.length > 1)
    .map((names) => {
      const change = names.length === 2 ? 'one of them' : 'all but one of them';
      return `${list(names)} are the same setup, so picking between them is only luck. Change ${change}.`;
    });
}

function mixedAgentChanges(agents: readonly AgentVariant[]): string[] {
  const differing = FIELDS.filter((field) => new Set(agents.map(field.value)).size > 1).map((field) => field.name);
  if (differing.length < 2) return [];
  return [`The agent versions differ in ${list(differing)}, so a win will not say which change caused it. Change only one of them.`];
}

function mixedProfileChanges(orchestrators: readonly OrchestratorVariant[]): string[] {
  const profiles = [...new Map(orchestrators.map(({ profile }) => [profileKey(profile), profile])).values()];
  const stageIds = new Set(profiles.flatMap((profile) => profile.stages.map((stage) => stage.id)));
  const differing = [...stageIds].filter((id) => {
    const keys = profiles.map((profile) => {
      const stage = profile.stages.find((item) => item.id === id);
      return stage ? stageKey(stage) : 'off';
    });
    return new Set(keys).size > 1;
  });
  if (differing.length < 2) return [];
  const names = list(profiles.map((profile) => profile.name));
  return [`Profiles ${names} differ in ${String(differing.length)} stages, so a win will not say which one caused it.`];
}

function modelsOf(profile: OrchestratorProfile): Set<string> {
  const steps = profile.stages.flatMap(activeSteps);
  return new Set([workSettings(profile).model, ...steps.map((step) => step.model)]);
}

function foreignModels(variants: readonly BlindVariantConfig[], orchestrators: readonly OrchestratorVariant[]): string[] {
  return variants.flatMap((variant, index) => {
    if (variant.kind !== 'job') return [];
    const other = orchestrators.find(({ profile }) => !modelsOf(profile).has(variant.model));
    if (!other) return [];
    const model = runModels[variant.model].name;
    return [
      `${versionName(index)} runs ${model}, which profile ${other.profile.name} does not use, so a win will not say whether the stages or the model caused it.`,
    ];
  });
}

function tooFewRounds(versions: number, rounds: number): string[] {
  const needed = roundsForClearSweep(versions);
  if (rounds >= needed) return [];
  const count = `${String(rounds)} ${rounds === 1 ? 'round' : 'rounds'}`;
  const odds = oddsText(chanceOfLuck(rounds, rounds, versions));
  return [
    `${count} cannot give a clear win between ${String(versions)} versions: even winning all of them happens by luck ${odds}. Use at least ${String(needed)} rounds.`,
  ];
}

export function setupWeaknesses(chosen: readonly BlindVariantConfig[], rounds: number, defaultModel: RunModelId): string[] {
  const variants = chosen.map((variant) =>
    variant.kind === 'orchestrator' ? { ...variant, profile: frozenProfile(variant.profile, defaultModel) } : variant,
  );
  const agents = variants.filter((variant) => variant.kind === 'job');
  const orchestrators = variants.filter((variant) => variant.kind === 'orchestrator');
  return [
    ...repeatedSetups(variants),
    ...mixedAgentChanges(agents),
    ...mixedProfileChanges(orchestrators),
    ...foreignModels(variants, orchestrators),
    ...tooFewRounds(variants.length, rounds),
  ];
}

export function tokenCeilingText(variants: readonly BlindVariantConfig[], rounds: number): string {
  const unlimited = variants.flatMap((variant, index) =>
    variant.kind === 'job' && !variant.limits?.maxTokens ? [versionName(index)] : [],
  );
  if (unlimited.length > 0) {
    return `${list(unlimited)} ${unlimited.length === 1 ? 'has' : 'have'} no token limit, so the whole test has no token ceiling.`;
  }
  const agents = variants.filter((variant) => variant.kind === 'job');
  const orchestratorRuns = (variants.length - agents.length) * rounds;
  if (agents.length === 0) return 'No token ceiling for the whole test: runs with a run profile follow the limits of their profile.';
  const ceiling = formatTokens(agents.reduce((sum, variant) => sum + (variant.limits?.maxTokens ?? 0) * rounds, 0));
  if (orchestratorRuns > 0) {
    return `Single agents can use at most ${ceiling} tokens. The ${String(orchestratorRuns)} runs with a run profile come on top, within the limits of their profile.`;
  }
  return `The whole test can use at most ${ceiling} tokens, over ${String(variants.length * rounds)} runs.`;
}
