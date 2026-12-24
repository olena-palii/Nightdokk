import { runModels } from '@/domain/types';
import { INITIAL_STAGE_DEFINITIONS } from '@/mocks/stageDefinitions';

const RENAMED_MODELS: Readonly<Record<string, keyof typeof runModels>> = {
  'claude-sonnet-4': 'claude-sonnet-5-5',
  'claude-opus-4': 'claude-opus-5-5',
  'gpt-5-codex': 'gpt-6.2-sol',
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

const RENAMED_STAGES: Readonly<Record<string, string>> = { 'Orchestrator Manager': 'Coordinator', Review: 'Agent review' };

function migrateStage(stage: unknown): unknown {
  if (!record(stage) || !Array.isArray(stage.versions)) return stage;
  const current = INITIAL_STAGE_DEFINITIONS.find((item) => item.id === stage.id);
  if (current?.kind === 'checks' && stage.kind === 'stage') return current;
  const name = typeof stage.name === 'string' ? (RENAMED_STAGES[stage.name] ?? stage.name) : stage.name;
  return { ...stage, name, versions: stage.versions.map(migrateVersion) };
}

function migrateStages(stages: unknown): unknown {
  return Array.isArray(stages) ? stages.map(migrateStage) : stages;
}

function migrateDraft(draft: unknown, base: unknown): unknown {
  if (Array.isArray(draft)) return { base, stages: migrateStages(draft) };
  return record(draft) ? { ...draft, stages: migrateStages(draft.stages) } : draft;
}

const migrateName = (name: unknown): unknown => (name === 'Default' ? 'default' : name);

export function migrateLibrary(data: unknown): unknown {
  if (!record(data) || !Array.isArray(data.saved)) return data;
  const saved = data.saved.map((profile: unknown) =>
    record(profile) ? { ...profile, name: migrateName(profile.name), stages: migrateStages(profile.stages) } : profile,
  );
  const { active, ...rest } = data;
  const marks = 'active' in data ? { preferred: migrateName(active), deprecated: [] } : {};
  return { ...rest, ...marks, saved, draft: migrateDraft(data.draft, migrateName(active)) };
}
