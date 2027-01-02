import { runModels } from '@/domain/types';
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
const OLD_ROLES = ['reproduce', 'implement', 'refactor'];
const OLD_ROLE_SKILLS = ['repo-search', 'test-suite', 'code-review'];
const OLD_INSTRUCTIONS = ['agents', 'helpers'].flatMap((workers) => {
  const text = `Check that the task has enough input and ask the owner when it does not. Choose which ${workers} work and in what order. Decide what to do with everything the checks and the reviewers return.`;
  return [text, `${text} Record every decision with its reason, and ask the owner only when you cannot decide.`];
});

const RENAMED_STAGES: Readonly<Record<string, string>> = { Review: 'Agent review' };

function migrateText(text: unknown): unknown {
  return typeof text === 'string' ? text.replace('what the coordinator can act on', 'what the run agent can act on') : text;
}

function migrateStage(stage: unknown): unknown {
  if (!record(stage) || !Array.isArray(stage.versions)) return stage;
  const name = typeof stage.name === 'string' ? (RENAMED_STAGES[stage.name] ?? stage.name) : stage.name;
  const versions = stage.versions
    .map(migrateVersion)
    .map((version) => (record(version) ? { ...version, instructions: migrateText(version.instructions) } : version));
  return { ...stage, name, versions };
}

interface OldStage {
  id: unknown;
  enabled: unknown;
  main: unknown;
  versions: unknown[];
}

const isOldStage = (stage: unknown): stage is OldStage & Record<string, unknown> => record(stage) && Array.isArray(stage.versions);

const mainOf = (stage: OldStage) => stage.versions[Number(stage.main) - 1];

function pickStep(version: unknown) {
  const steps = record(version) && Array.isArray(version.steps) ? version.steps.filter(record) : [];
  return steps.find((step) => MAIN_STEPS.includes(String(step.id))) ?? steps.find((step) => step.enabled) ?? steps[0];
}

function isWorking(role: OldStage): boolean {
  const version = mainOf(role);
  const steps = record(version) && Array.isArray(version.steps) ? version.steps.filter(record) : [];
  return role.enabled !== false && steps.some((step) => step.enabled);
}

function workSkills(coordinator: OldStage, working: readonly OldStage[]): string[] {
  const added = [coordinator, ...working].flatMap((role) => {
    const skills = pickStep(mainOf(role))?.skills;
    return Array.isArray(skills) ? skills.map(String).filter((skill) => !OLD_ROLE_SKILLS.includes(skill)) : [];
  });
  return [...new Set([...working.map((role) => String(role.id)), ...added])];
}

function workStage(coordinator: OldStage, roles: readonly OldStage[]) {
  const seed = INITIAL_STAGE_DEFINITIONS.find((stage) => stage.id === 'work');
  const working = roles.filter(isWorking);
  const lead = working.find((role) => role.id === 'implement') ?? working[0] ?? roles[0];
  if (!seed || !lead) return null;
  const skills = workSkills(coordinator, working);
  const led = mainOf(coordinator);
  const own = record(led) && !OLD_INSTRUCTIONS.includes(String(led.instructions)) ? led.instructions : undefined;
  const versions = lead.versions.map((version, index) => {
    const base = seed.versions[Math.min(index, seed.versions.length - 1)];
    const picked = pickStep(version);
    const { model, effort, agent } = picked ?? {};
    return {
      instructions: own ?? base?.instructions,
      steps: [{ ...base?.steps[0], ...(picked && { model, effort, agent }), skills }],
    };
  });
  return { ...seed, main: lead.main, versions };
}

function toWorkAgent(stages: readonly unknown[]): unknown[] {
  const coordinator = stages.filter(isOldStage).find((stage) => stage.id === 'orchestrator');
  if (!coordinator) return [...stages];
  const roles = stages.filter(isOldStage).filter((stage) => OLD_ROLES.includes(String(stage.id)));
  const work = workStage(coordinator, roles);
  const rest = stages.filter((stage) => !record(stage) || (stage.id !== 'orchestrator' && !OLD_ROLES.includes(String(stage.id))));
  return work ? [work, ...rest] : [...stages];
}

function ownLimits(step: unknown) {
  if (!record(step) || !record(step.limits)) return step;
  const { maxStarts, ...limits } = step.limits;
  return { ...step, limits: maxStarts === undefined ? limits : { ...limits, maxRounds: maxStarts } };
}

function withoutStageLimits(stage: unknown) {
  if (!record(stage) || !Array.isArray(stage.versions)) return stage;
  const versions = stage.versions.map((version: unknown) => {
    if (!record(version) || !Array.isArray(version.steps)) return version;
    const kept: Record<string, unknown> = { ...version, steps: version.steps.map(ownLimits) };
    delete kept.limits;
    return kept;
  });
  return { ...stage, versions };
}

const REMOVED_STAGES: readonly unknown[] = ['verify', 'ci'];

function migrateStages(stages: unknown): unknown {
  if (!Array.isArray(stages)) return stages;
  const kept = stages.filter((stage) => !record(stage) || !REMOVED_STAGES.includes(stage.id)).map(migrateStage);
  return toWorkAgent(kept).map(withoutStageLimits);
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
  return {
    default: chosen ? rename(chosen) : names.find((name) => !deprecated.includes(name)),
    projectDefaults: data.projectDefaults ?? {},
    projects: data.projects ?? {},
    deprecated,
  };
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
