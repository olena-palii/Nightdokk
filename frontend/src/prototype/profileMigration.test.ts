import { expect, it } from 'vitest';
import { INITIAL_PROFILES } from '@/mocks/profiles';
import { INITIAL_STAGE_DEFINITIONS } from '@/mocks/stageDefinitions';
import { migrateLibrary } from './profileMigration';

type Stages = typeof INITIAL_STAGE_DEFINITIONS;

function oldShape(stages: Stages, model: string) {
  return stages.map((stage) => ({
    ...stage,
    versions: stage.versions.map((version) => ({
      ...version,
      steps: version.steps.map((step) => ({ ...Object.fromEntries(Object.entries(step).filter(([key]) => key !== 'effort')), model })),
    })),
  }));
}

it("renames old models and gives a step without effort its model's default", () => {
  const old = { saved: [{ name: 'Mine', stages: oldShape(INITIAL_STAGE_DEFINITIONS, 'claude-opus-4') }], draft: null, active: 'Mine' };
  const migrated = migrateLibrary(old) as { saved: { stages: Stages }[] };
  const steps = migrated.saved.flatMap((profile) => profile.stages.flatMap((stage) => stage.versions.flatMap((v) => v.steps)));
  expect(steps.length).toBeGreaterThan(0);
  expect(steps.every((step) => step.model === 'claude-opus' && step.effort === 'medium')).toBe(true);
});

it('maps the old Codex model to the current one', () => {
  const old = { saved: [{ name: 'Mine', stages: oldShape(INITIAL_STAGE_DEFINITIONS, 'gpt-5-codex') }], draft: null, active: 'Mine' };
  const migrated = migrateLibrary(old) as { saved: { stages: Stages }[] };
  expect(migrated.saved[0]?.stages[0]?.versions[0]?.steps[0]?.model).toBe('gpt-sol');
});

it.each([
  ['claude-opus-5-5', 'claude-opus'],
  ['claude-sonnet-5-5', 'claude-sonnet'],
  ['claude-haiku-5-5', 'claude-haiku'],
  ['gpt-6.2-sol', 'gpt-sol'],
  ['gemini-4-neon', 'gemini-neon'],
])('moves a saved exact version %s to its family and keeps the effort', (saved, family) => {
  const stages = INITIAL_STAGE_DEFINITIONS.map((stage) => ({
    ...stage,
    versions: stage.versions.map((version) => ({
      ...version,
      steps: version.steps.map((step) => ({ ...step, model: saved, effort: 'high' })),
    })),
  }));
  const migrated = migrateLibrary({
    saved: [{ name: 'Mine', stages }],
    draft: null,
    default: 'Mine',
    projectDefaults: {},
    projects: {},
    deprecated: [],
  }) as {
    saved: { stages: Stages }[];
  };
  const steps = migrated.saved.flatMap((profile) => profile.stages.flatMap((stage) => stage.versions.flatMap((v) => v.steps)));
  expect(steps.length).toBeGreaterThan(0);
  expect(steps.every((step) => step.model === family && step.effort === 'high')).toBe(true);
});

it('renames the old Default profile and turns the old active selection into the default', () => {
  const old = { saved: [{ name: 'Default', stages: INITIAL_STAGE_DEFINITIONS }], draft: null, active: 'Default' };
  expect(migrateLibrary(old)).toEqual({
    saved: [{ name: 'Standard', stages: INITIAL_STAGE_DEFINITIONS }],
    draft: null,
    default: 'Standard',
    projectDefaults: {},
    projects: {},
    deprecated: [],
  });
});

const OLD_TEXT =
  'Check that the task has enough input and ask the owner when it does not. Choose which agents work and in what order. Decide what to do with everything the checks and the reviewers return.';

type OldAgent = [model: string, effort: string, agent: string, skills: string[]];

function oldStage(id: string, limits: object, versions: OldAgent[], enabled = true) {
  const kind = id === 'orchestrator' ? id : 'work';
  return {
    id,
    name: id,
    kind,
    summary: id,
    enabled: true,
    main: 2,
    versions: versions.map(([model, effort, agent, skills], index) => ({
      instructions:
        id === 'orchestrator' && index === 1
          ? `${OLD_TEXT} Record every decision with its reason, and ask the owner only when you cannot decide.`
          : OLD_TEXT,
      limits,
      steps: [{ id: kind === 'orchestrator' ? 'orch-main' : id, name: id, description: id, enabled, model, effort, agent, skills }],
    })),
  };
}

const RUN_LIMITS = { maxRounds: 7, maxMinutes: 90, maxTokens: 500_000 };

function oldProfile(work: { model?: string; effort?: string; refactor?: boolean } = {}) {
  const { model, effort, refactor = true } = work;
  const agent = (name: string, ...skills: [string[], string[]]): OldAgent[] =>
    skills.map((list) => [model ?? 'claude-sonnet', effort ?? 'medium', name, list]);
  const coordinator: OldAgent[] = [
    ['claude-sonnet', 'medium', 'autonomous', ['repo-search']],
    ['claude-opus', 'high', 'autonomous', ['repo-search', 'code-review']],
  ];
  const review = INITIAL_STAGE_DEFINITIONS.filter((stage) => stage.id === 'review').map((stage) => ({
    ...stage,
    versions: stage.versions.map((version) => ({
      ...version,
      instructions: version.instructions.replace('the run agent can act on', 'the coordinator can act on'),
    })),
  }));
  return [
    oldStage('orchestrator', RUN_LIMITS, coordinator),
    oldStage('reproduce', { maxRounds: 2 }, agent('tester', ['test-suite'], ['repo-search', 'test-suite'])),
    oldStage('implement', { maxRounds: 3 }, agent('coder', ['repo-search'], ['repo-search', 'test-suite'])),
    oldStage('refactor', { maxRounds: 2 }, agent('coder', ['code-review'], ['code-review', 'repo-search']), refactor),
    ...review,
  ];
}

const library = (stages: unknown) => ({
  saved: [{ name: 'Mine', stages }],
  draft: { base: 'Mine', stages },
  default: 'Mine',
  projectDefaults: {},
  projects: {},
  deprecated: [],
});

const migrated = INITIAL_STAGE_DEFINITIONS.map((stage) =>
  stage.id === 'work'
    ? {
        ...stage,
        versions: stage.versions.map((version) => ({
          ...version,
          steps: version.steps.map((step) => ({ ...step, model: 'claude-sonnet' })),
        })),
      }
    : stage,
);

it('turns a saved coordinator and its three run agents into the run agent of today', () => {
  expect(migrateLibrary(library(oldProfile()))).toEqual(library(migrated));
});

it('takes the instructions of the first published prototype for the default ones', () => {
  const first: unknown = JSON.parse(JSON.stringify(oldProfile()).replaceAll('which agents work', 'which helpers work'));
  expect(migrateLibrary(library(first))).toEqual(library(migrated));
});

it('leaves out the skill of a run agent that was turned off', () => {
  const lowCost = INITIAL_PROFILES.find(({ name }) => name === 'Low cost');
  const migrated = migrateLibrary(library(oldProfile({ model: 'claude-haiku', effort: 'low', refactor: false }))) as {
    saved: { stages: Stages }[];
  };
  expect(migrated.saved[0]?.stages[0]).toEqual(lowCost?.stages[0]);
});

it('keeps the instructions and the added skills that you wrote', () => {
  const [coordinator, reproduce, implement, ...rest] = oldProfile();
  if (!coordinator || !reproduce || !implement) throw new Error('Missing old stage');
  const own = {
    ...coordinator,
    versions: coordinator.versions.map((version) => ({
      ...version,
      instructions: 'Mine',
      steps: version.steps.map((step) => ({ ...step, skills: [...step.skills, 'web-research'] })),
    })),
  };
  const added = {
    ...implement,
    versions: implement.versions.map((version) => ({
      ...version,
      steps: version.steps.map((step) => ({ ...step, skills: [...step.skills, 'design-review'] })),
    })),
  };
  const migrated = migrateLibrary(library([own, reproduce, added, ...rest])) as { saved: { stages: Stages }[] };
  expect(migrated.saved[0]?.stages[0]?.versions.at(-1)).toMatchObject({
    instructions: 'Mine',
    steps: [{ skills: ['reproduce', 'implement', 'refactor', 'web-research', 'design-review'] }],
  });
});

it('takes the main agent of a work role that had several steps', () => {
  type Old = ReturnType<typeof oldStage>;
  const [coordinator, , implement, , review] = oldProfile() as [Old, Old, Old, Old, Old];
  const [step] = implement.versions[0]?.steps ?? [];
  const plan = { ...step, id: 'imp-plan', agent: 'architect' };
  const code = { ...step, id: 'imp-code', agent: 'coder', effort: 'low' };
  const old = {
    ...implement,
    kind: 'stage',
    main: 1,
    versions: [{ instructions: '', steps: [plan, code] }],
  };
  const migrated = migrateLibrary(library([coordinator, old, review])) as { saved: { stages: Stages }[] };
  expect(migrated.saved[0]?.stages[0]?.versions[0]?.steps).toMatchObject([{ agent: 'coder', effort: 'low' }]);
});

it('leaves broken data alone, so the caller can reject it', () => {
  expect(migrateLibrary('nope')).toBe('nope');
  const broken = { saved: [{ name: 'Mine', stages: [{ id: 'nowhere' }] }], draft: null, active: 'Mine' };
  expect(migrateLibrary(broken)).toMatchObject({ saved: broken.saved });
});

it('keeps the marks of a library that already has them', () => {
  const stored = {
    saved: [{ name: 'Mine', stages: INITIAL_STAGE_DEFINITIONS }],
    draft: null,
    default: 'Mine',
    projectDefaults: {},
    projects: {},
    deprecated: [],
  };
  expect(migrateLibrary(stored)).toEqual(stored);
});

it('makes the preferred profile the default, or the first one that is not deprecated', () => {
  const saved = ['default', 'Mine', 'Other'].map((name) => ({ name, stages: INITIAL_STAGE_DEFINITIONS }));
  const draft = { base: 'default', stages: INITIAL_STAGE_DEFINITIONS };
  expect(migrateLibrary({ saved, draft, preferred: 'Mine', deprecated: ['default'] })).toMatchObject({
    default: 'Mine',
    projectDefaults: {},
    projects: {},
    deprecated: ['Standard'],
    draft: { base: 'Standard' },
  });
  expect(migrateLibrary({ saved, draft: null, preferred: null, deprecated: ['default'] })).toMatchObject({ default: 'Mine' });
});

it('keeps a profile of your own called default once the first profile has its new name', () => {
  const saved = ['standard', 'default'].map((name) => ({ name, stages: INITIAL_STAGE_DEFINITIONS }));
  expect(migrateLibrary({ saved, draft: null, default: 'default', projectDefaults: {}, projects: {}, deprecated: [] })).toMatchObject({
    saved: [{ name: 'Standard' }, { name: 'default' }],
    default: 'default',
  });
});

it('gives the starting profiles their names in words, with their marks and unsaved edits', () => {
  const saved = ['standard', 'low-cost', 'double-review', 'Mine'].map((name) => ({ name, stages: INITIAL_STAGE_DEFINITIONS }));
  const draft = { base: 'double-review', stages: INITIAL_STAGE_DEFINITIONS };
  expect(migrateLibrary({ saved, draft, default: 'low-cost', projectDefaults: {}, projects: {}, deprecated: ['standard'] })).toMatchObject({
    saved: [{ name: 'Standard' }, { name: 'Low cost' }, { name: 'Double review' }, { name: 'Mine' }],
    draft: { base: 'Double review' },
    default: 'Low cost',
    projectDefaults: {},
    projects: {},
    deprecated: ['Standard'],
  });
});

it('keeps an old name when a profile of your own already has the new one', () => {
  const saved = ['low-cost', 'Low Cost'].map((name) => ({ name, stages: INITIAL_STAGE_DEFINITIONS }));
  const stored = { saved, draft: null, default: 'Low Cost', projectDefaults: {}, projects: {}, deprecated: ['low-cost'] };
  expect(migrateLibrary(stored)).toEqual(stored);
});

it('says that old unsaved edits started from the profile that was active', () => {
  const old = { saved: [{ name: 'Mine', stages: INITIAL_STAGE_DEFINITIONS }], draft: INITIAL_STAGE_DEFINITIONS, active: 'Mine' };
  expect(migrateLibrary(old)).toMatchObject({ draft: { base: 'Mine', stages: INITIAL_STAGE_DEFINITIONS } });
});

it('drops the checks that a profile used to set', () => {
  const checks = ['verify', 'ci'].map((id) => ({ id, name: id, kind: 'checks', versions: [{ instructions: '', steps: [], scripts: [] }] }));
  expect(migrateLibrary(library([...INITIAL_STAGE_DEFINITIONS, ...checks]))).toEqual(library(INITIAL_STAGE_DEFINITIONS));
});

it('drops the run limits of a saved stage, and counts the starts of a review agent as rounds', () => {
  const stages = INITIAL_STAGE_DEFINITIONS.map((stage) => ({
    ...stage,
    versions: stage.versions.map((version) => ({
      ...version,
      limits: { maxRounds: 2 },
      steps: version.steps.map((step) => ({ ...step, limits: { maxStarts: 1, maxTokens: 10 } })),
    })),
  }));
  const migrated = migrateLibrary(library(stages)) as { saved: { stages: Stages }[] };
  const versions = migrated.saved[0]?.stages.flatMap((stage) => stage.versions) ?? [];
  expect(versions.length).toBeGreaterThan(0);
  expect(versions.map((version) => 'limits' in version)).not.toContain(true);
  expect(versions.flatMap((version) => version.steps.map((step) => step.limits))[0]).toEqual({ maxRounds: 1, maxTokens: 10 });
});
