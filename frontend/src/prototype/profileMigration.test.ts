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
  expect(steps.every((step) => step.model === 'claude-opus-5-5' && step.effort === 'medium')).toBe(true);
});

it('maps the old Codex model to the current one', () => {
  const old = { saved: [{ name: 'Mine', stages: oldShape(INITIAL_STAGE_DEFINITIONS, 'gpt-5-codex') }], draft: null, active: 'Mine' };
  const migrated = migrateLibrary(old) as { saved: { stages: Stages }[] };
  expect(migrated.saved[0]?.stages[0]?.versions[0]?.steps[0]?.model).toBe('gpt-6.2-sol');
});

it('renames the old Default profile and turns the old active selection into the preferred mark', () => {
  const old = { saved: [{ name: 'Default', stages: INITIAL_STAGE_DEFINITIONS }], draft: null, active: 'Default' };
  expect(migrateLibrary(old)).toEqual({
    saved: [{ name: 'default', stages: INITIAL_STAGE_DEFINITIONS }],
    draft: null,
    preferred: 'default',
    deprecated: [],
  });
});

it('leaves broken data alone, so the caller can reject it', () => {
  expect(migrateLibrary('nope')).toBe('nope');
  const broken = { saved: [{ name: 'Mine', stages: [{ id: 'nowhere' }] }], draft: null, active: 'Mine' };
  expect(migrateLibrary(broken)).toMatchObject({ saved: broken.saved });
});

it('keeps the marks of a library that already has them', () => {
  const stored = { saved: [{ name: 'Mine', stages: INITIAL_STAGE_DEFINITIONS }], draft: null, preferred: null, deprecated: [] };
  expect(migrateLibrary(stored)).toEqual(stored);
});

it('says that old unsaved edits started from the profile that was active', () => {
  const old = { saved: [{ name: 'Mine', stages: INITIAL_STAGE_DEFINITIONS }], draft: INITIAL_STAGE_DEFINITIONS, active: 'Mine' };
  expect(migrateLibrary(old)).toMatchObject({ draft: { base: 'Mine', stages: INITIAL_STAGE_DEFINITIONS } });
});

it('renames the old manager and gives old checks their scripts in place of agent steps', () => {
  const old = INITIAL_STAGE_DEFINITIONS.map((stage) => ({
    ...stage,
    name: stage.id === 'orchestrator' ? 'Orchestrator Manager' : stage.name,
    kind: stage.kind === 'checks' ? 'stage' : stage.kind,
    versions: stage.versions.map(({ instructions, limits, steps }) => ({ instructions, limits, steps })),
  }));
  const stored = { saved: [{ name: 'Mine', stages: old }], draft: null, preferred: null, deprecated: [] };
  expect(migrateLibrary(stored)).toEqual({ ...stored, saved: [{ name: 'Mine', stages: INITIAL_STAGE_DEFINITIONS }] });
});
