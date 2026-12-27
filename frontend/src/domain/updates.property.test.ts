import fc from 'fast-check';
import { expect, it } from 'vitest';
import { versionLabel, versionNote, type RunningVersion, type UpdateState } from './updates';

const OTHER_STATES: UpdateState[] = ['checking', 'behind', 'diverged', 'local_changes', 'no_remote', 'check_failed', 'unknown_version'];

const version = fc.record({
  state: fc.constantFrom<UpdateState>('up_to_date', ...OTHER_STATES),
  commit: fc.constant('0123456789'),
  short_commit: fc.constant('0123456'),
  has_local_changes: fc.boolean(),
  ahead: fc.nat(),
  behind: fc.nat(),
  missing: fc.constant([]),
  checked_at: fc.option(fc.constant('2026-01-01T10:00:00Z')),
}) satisfies fc.Arbitrary<RunningVersion>;

it('says up to date for that state only', () => {
  fc.assert(
    fc.property(version, (running) => {
      expect(versionLabel(running) === 'Up to date').toBe(running.state === 'up_to_date');
    }),
  );
});

it('counts one missing commit in the singular and every other number in the plural', () => {
  fc.assert(
    fc.property(fc.nat(), (behind) => {
      expect(versionLabel({ state: 'behind', behind })).toBe(`${String(behind)} ${behind === 1 ? 'commit' : 'commits'} behind main`);
    }),
    { examples: [[1]] },
  );
});

it('mentions changed files whenever there are some', () => {
  fc.assert(
    fc.property(version, (running) => {
      expect(versionNote(running).includes('files were changed')).toBe(running.has_local_changes);
    }),
  );
});

it('describes the last check when main is out of reach only if a check has worked', () => {
  fc.assert(
    fc.property(version, fc.constantFrom<UpdateState>('check_failed', 'no_remote'), (running, state) => {
      const note = versionNote({ ...running, state });
      expect(note.includes('At the last successful check')).toBe(running.checked_at !== null);
    }),
  );
});
