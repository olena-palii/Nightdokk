import { runModels } from '@/domain/types';
import type { StageDefinition } from '@/features/stage-config/stageData';
import { INITIAL_STAGE_DEFINITIONS } from '@/mocks/stageDefinitions';

const RENAMED_MODELS: Readonly<Record<string, keyof typeof runModels>> = {
  'claude-sonnet-4': 'claude-sonnet',
  'claude-opus-4': 'claude-opus',
  'gpt-5-codex': 'gpt-sol',
  'claude-opus-5-5': 'claude-opus',
  'claude-sonnet-5-5': 'claude-sonnet',
  'claude-haiku-5-5': 'claude-haiku',
  'gpt-6.2-sol': 'gpt-sol',
  'gemini-4-neon': 'gemini-neon',
};

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function migrateStep(step: unknown): unknown {
  if (!record(step) || typeof step.model !== 'string') return step;
  const model = RENAMED_MODELS[step.model] ?? step.model;
  if (!Object.hasOwn(runModels, model)) return step;
  const effort = step.effort ?? runModels[model as keyof typeof runModels].defaultEffort;
  return { ...step, model, effort };
}

function migrateVersion(version: unknown): unknown {
  return record(version) && Array.isArray(version.steps) ? { ...version, steps: version.steps.map(migrateStep) } : version;
}

const MAIN_STEPS = ['rep-test', 'imp-code', 'ref-clean'];

function toOneAgent(version: unknown, role: StageDefinition): unknown {
  if (!record(version) || !Array.isArray(version.steps)) return version;
  const steps = version.steps.filter(record);
  const kept = steps.find((step) => MAIN_STEPS.includes(String(step.id))) ?? steps.find((step) => step.enabled) ?? steps[0];
  const agent = { ...(kept ?? role.versions[0]?.steps[0]), id: role.id, name: role.name, description: role.summary };
  return { ...version, steps: [{ ...agent, enabled: steps.some((step) => step.enabled), limits: undefined }] };
}

function toWorkRole<T extends { kind?: unknown; versions: unknown[] }>(stage: T, current: StageDefinition | undefined) {
  if (current?.kind !== 'work' || stage.kind !== 'stage') return stage;
  return { ...stage, kind: 'work', versions: stage.versions.map((version) => toOneAgent(version, current)) };
}

const RENAMED_STAGES: Readonly<Record<string, string>> = { 'Orchestrator Manager': 'Coordinator', Review: 'Agent review' };

function migrateStage(stage: unknown): unknown {
  if (!record(stage) || !Array.isArray(stage.versions)) return stage;
  const current = INITIAL_STAGE_DEFINITIONS.find((item) => item.id === stage.id);
  const name = typeof stage.name === 'string' ? (RENAMED_STAGES[stage.name] ?? stage.name) : stage.name;
  return toWorkRole({ ...stage, name, versions: stage.versions.map(migrateVersion) }, current);
}

const REMOVED_STAGES: readonly unknown[] = ['verify', 'ci'];

function migrateStages(stages: unknown): unknown {
  if (!Array.isArray(stages)) return stages;
  return stages.filter((stage) => !record(stage) || !REMOVED_STAGES.includes(stage.id)).map(migrateStage);
}

type Rename = (name: unknown) => unknown;

function migrateDraft(draft: unknown, active: unknown, rename: Rename): unknown {
  if (Array.isArray(draft)) return { base: rename(active), stages: migrateStages(draft) };
  return record(draft) ? { ...draft, base: rename(draft.base), stages: migrateStages(draft.stages) } : draft;
}

const RENAMED_PROFILES: Readonly<Record<string, string>> = {
  Default: 'Standard',
  default: 'Standard',
  standard: 'Standard',
  'low-cost': 'Low cost',
  'double-review': 'Double review',
};

function seedRename(saved: readonly unknown[]): Rename {
  const names = saved.map((profile) => (record(profile) ? String(profile.name) : ''));
  return (name) => {
    if (typeof name !== 'string' || !Object.hasOwn(RENAMED_PROFILES, name)) return name;
    const next = RENAMED_PROFILES[name];
    const taken = names.some((other) => other !== name && other.toLowerCase() === next?.toLowerCase());
    return taken ? name : next;
  };
}

function migrateMarks(data: Record<string, unknown>, names: readonly unknown[], rename: Rename) {
  const deprecated: unknown[] = Array.isArray(data.deprecated) ? data.deprecated.map(rename) : [];
  const chosen = data.default ?? data.preferred ?? data.active;
  return { default: chosen ? rename(chosen) : names.find((name) => !deprecated.includes(name)), deprecated };
}

export function migrateLibrary(data: unknown): unknown {
  if (!record(data) || !Array.isArray(data.saved)) return data;
  const rename = seedRename(data.saved);
  const saved = data.saved.map((profile: unknown) =>
    record(profile) ? { ...profile, name: rename(profile.name), stages: migrateStages(profile.stages) } : profile,
  );
  const names = saved.map((profile: unknown) => (record(profile) ? profile.name : null));
  return { saved, ...migrateMarks(data, names, rename), draft: migrateDraft(data.draft, data.active, rename) };
}
