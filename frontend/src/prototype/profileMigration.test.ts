import { expect, it } from 'vitest';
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
  const migrated = migrateLibrary({ saved: [{ name: 'Mine', stages }], draft: null, default: 'Mine', deprecated: [] }) as {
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
    deprecated: [],
  });
});

it('keeps one agent of a work role that had several steps, with the limits of the role', () => {
  const [review] = INITIAL_STAGE_DEFINITIONS.find((stage) => stage.id === 'review')?.versions.at(-1)?.steps ?? [];
  if (!review) throw new Error('Missing review step');
  const plan = { ...review, id: 'imp-plan', name: 'Architecture check', agent: 'architect', enabled: true };
  const code = { ...review, id: 'imp-code', name: 'Write implementation', agent: 'coder', effort: 'low', enabled: true };
  const off = { ...review, id: 'step-1', name: 'My own step', agent: 'planner', enabled: false };
  const on = { ...off, id: 'step-2', agent: 'tester', enabled: true };
  const limits = { maxRounds: 4 };
  const version = (steps: object[]) => ({ instructions: 'Mine', limits, steps });
  const stage = { id: 'implement', name: 'Implement', kind: 'stage', summary: 'Mine', enabled: true, main: 1 };
  const old = { ...stage, versions: [version([plan, code]), version([off, on]), version([off]), version([])] };
  const stored = { saved: [{ name: 'Mine', stages: [old] }], draft: null, default: 'Mine', deprecated: [] };

  const agent = (name: string, enabled: boolean) => ({
    instructions: 'Mine',
    limits,
    steps: [{ name: 'Implement', agent: name, enabled }],
  });
  const migrated = migrateLibrary(stored) as { saved: { stages: Stages }[] };
  expect(migrated).toMatchObject({
    saved: [
      {
        stages: [{ kind: 'work', versions: [agent('coder', true), agent('tester', true), agent('planner', false), agent('coder', false)] }],
      },
    ],
  });
  expect(migrated.saved[0]?.stages[0]?.versions[0]?.steps[0]).toMatchObject({ effort: 'low', limits: undefined });
});

it('leaves broken data alone, so the caller can reject it', () => {
  expect(migrateLibrary('nope')).toBe('nope');
  const broken = { saved: [{ name: 'Mine', stages: [{ id: 'nowhere' }] }], draft: null, active: 'Mine' };
  expect(migrateLibrary(broken)).toMatchObject({ saved: broken.saved });
});

it('keeps the marks of a library that already has them', () => {
  const stored = { saved: [{ name: 'Mine', stages: INITIAL_STAGE_DEFINITIONS }], draft: null, default: 'Mine', deprecated: [] };
  expect(migrateLibrary(stored)).toEqual(stored);
});

it('makes the preferred profile the default, or the first one that is not deprecated', () => {
  const saved = ['default', 'Mine', 'Other'].map((name) => ({ name, stages: INITIAL_STAGE_DEFINITIONS }));
  const draft = { base: 'default', stages: INITIAL_STAGE_DEFINITIONS };
  expect(migrateLibrary({ saved, draft, preferred: 'Mine', deprecated: ['default'] })).toMatchObject({
    default: 'Mine',
    deprecated: ['Standard'],
    draft: { base: 'Standard' },
  });
  expect(migrateLibrary({ saved, draft: null, preferred: null, deprecated: ['default'] })).toMatchObject({ default: 'Mine' });
});

it('keeps a profile of your own called default once the first profile has its new name', () => {
  const saved = ['standard', 'default'].map((name) => ({ name, stages: INITIAL_STAGE_DEFINITIONS }));
  expect(migrateLibrary({ saved, draft: null, default: 'default', deprecated: [] })).toMatchObject({
    saved: [{ name: 'Standard' }, { name: 'default' }],
    default: 'default',
  });
});

it('gives the starting profiles their names in words, with their marks and unsaved edits', () => {
  const saved = ['standard', 'low-cost', 'double-review', 'Mine'].map((name) => ({ name, stages: INITIAL_STAGE_DEFINITIONS }));
  const draft = { base: 'double-review', stages: INITIAL_STAGE_DEFINITIONS };
  expect(migrateLibrary({ saved, draft, default: 'low-cost', deprecated: ['standard'] })).toMatchObject({
    saved: [{ name: 'Standard' }, { name: 'Low cost' }, { name: 'Double review' }, { name: 'Mine' }],
    draft: { base: 'Double review' },
    default: 'Low cost',
    deprecated: ['Standard'],
  });
});

it('keeps an old name when a profile of your own already has the new one', () => {
  const saved = ['low-cost', 'Low Cost'].map((name) => ({ name, stages: INITIAL_STAGE_DEFINITIONS }));
  const stored = { saved, draft: null, default: 'Low Cost', deprecated: ['low-cost'] };
  expect(migrateLibrary(stored)).toEqual(stored);
});

it('says that old unsaved edits started from the profile that was active', () => {
  const old = { saved: [{ name: 'Mine', stages: INITIAL_STAGE_DEFINITIONS }], draft: INITIAL_STAGE_DEFINITIONS, active: 'Mine' };
  expect(migrateLibrary(old)).toMatchObject({ draft: { base: 'Mine', stages: INITIAL_STAGE_DEFINITIONS } });
});

it('renames the old manager and drops the checks that a profile used to set', () => {
  const checks = ['verify', 'ci'].map((id) => ({ id, name: id, kind: 'checks', versions: [{ instructions: '', steps: [], scripts: [] }] }));
  const renamed = INITIAL_STAGE_DEFINITIONS.map((stage) =>
    stage.id === 'orchestrator' ? { ...stage, name: 'Orchestrator Manager' } : stage,
  );
  const old = [...renamed.slice(0, 4), ...checks, ...renamed.slice(4)];
  const stored = { saved: [{ name: 'Mine', stages: old }], draft: { base: 'Mine', stages: old }, default: 'Mine', deprecated: [] };
  expect(migrateLibrary(stored)).toEqual({
    ...stored,
    saved: [{ name: 'Mine', stages: INITIAL_STAGE_DEFINITIONS }],
    draft: { base: 'Mine', stages: INITIAL_STAGE_DEFINITIONS },
  });
});
