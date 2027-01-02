import { expect, it } from 'vitest';
import { SnapshotNotFoundError } from '../core/errors.ts';
import type { SnapshotRepositoryPort } from '../core/repositories.ts';
import { ConfigSnapshot, sha256Of } from '../core/project.ts';
import { create } from '../core/model.ts';
import { ID, NOW } from '../test/samples.ts';
import { aRun } from '../test/storedRuns.ts';
import { ProfileUnreadableError, readProfile } from './runProfiles.ts';

const WORK = { version: 2, name: 'build', provider: 'codex', mode: 'autonomous', agent: 'coder', prompt: 'Do it.', needs_approval: true };

const stored = (payload_json: string): SnapshotRepositoryPort => ({
  saveOrGetSnapshot: (snapshot) => snapshot,
  getSnapshot: () =>
    create(ConfigSnapshot, { id: ID, kind: 'orchestrator', payload_json, sha256: sha256Of(payload_json), created_at: NOW }),
});
const failing = (error: Error): SnapshotRepositoryPort => ({
  ...stored('{}'),
  getSnapshot: () => {
    throw error;
  },
});

function problemOf(snapshots: SnapshotRepositoryPort): string {
  try {
    readProfile(snapshots, aRun(2));
  } catch (error) {
    if (error instanceof ProfileUnreadableError) return error.error;
    throw error;
  }
  throw new Error('The profile was read');
}

it('reads the profile of the current step, and of the work when there is none', () => {
  const step = { id: 'implement', agent: 'coder', prompt: 'Do it.', human_gate: true };
  const graph = { version: 1, name: 'build', defaults: { provider: 'codex', mode: 'autonomous' }, steps: [step] };
  expect(readProfile(stored(JSON.stringify(WORK)), aRun(2))).toEqual(WORK);
  for (const current_step_id of ['implement', null, '']) {
    expect(readProfile(stored(JSON.stringify(graph)), aRun(2, { current_step_id }))).toEqual(WORK);
  }
});

it('a profile that is not stored cannot be read', () => {
  const error = new SnapshotNotFoundError(ID);
  expect(() => readProfile(failing(error), aRun(2))).toThrow(new ProfileUnreadableError(error));
  expect(problemOf(failing(error))).toBe(`Config snapshot not found: ${ID}`);
});

it('names every broken field in one line', () => {
  const problem = problemOf(stored(JSON.stringify({ ...WORK, name: '', agent: 1 })));
  expect(problem).toMatch(/^name: .+; agent: .+$/);
  expect(problemOf(stored('{"version": 1, "name": "build", "steps": []}'))).toBe("The workflow has no step 'step'");
  expect(problemOf(stored('{\n  broken\n}'))).toMatch(/^Not JSON: [^\n]+$/);
});

it('a step is named as it is stored', () => {
  const payload = '{"version": 1, "name": "build", "steps": []}';
  const run = aRun(2, { current_step_id: 'a\nb' });
  expect(() => readProfile(stored(payload), run)).toThrow("The workflow has no step 'a\nb'");
});

it('an error of the database is not taken for a broken profile', () => {
  expect(() => problemOf(failing(new Error('database is locked')))).toThrow('database is locked');
});
