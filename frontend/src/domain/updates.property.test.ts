import fc from 'fast-check';
import { expect, it } from 'vitest';
import { updateContents, versionLabel, versionNote, type ChangeKind, type RunningVersion, type UpdateState } from './updates';

const OTHER_STATES: UpdateState[] = ['checking', 'behind', 'diverged', 'local_changes', 'no_remote', 'check_failed', 'unknown_version'];

const kind = fc.constantFrom<ChangeKind>('page', 'code', 'migration', 'packages', 'image', 'start_scripts');

const version = fc.record({
  state: fc.constantFrom<UpdateState>('up_to_date', ...OTHER_STATES),
  commit: fc.constant('0123456789'),
  short_commit: fc.constant('0123456'),
  has_local_changes: fc.boolean(),
  ahead: fc.nat(),
  behind: fc.nat(),
  missing: fc.constant([]),
  brings: fc.uniqueArray(kind),
  keeps_running: fc.boolean(),
  checked_at: fc.option(fc.constant('2026-01-01T10:00:00Z')),
}) satisfies fc.Arbitrary<RunningVersion>;

const RUNNING: RunningVersion = {
  state: 'behind',
  commit: null,
  short_commit: null,
  has_local_changes: false,
  ahead: 0,
  behind: 1,
  missing: [],
  brings: [],
  keeps_running: false,
  checked_at: null,
};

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

it('sends someone to the computer only for the scripts of npm start', () => {
  fc.assert(
    fc.property(version, (running) => {
      const contents = updateContents(running);
      expect(contents === null).toBe(running.behind === 0);
      if (contents === null) return;
      const needed = running.brings.includes('start_scripts');
      expect(contents.summary.includes('Nothing to do at the computer')).toBe(!needed);
      expect(contents.summary.includes('must be done at the computer')).toBe(needed);
      expect(contents.changes).toHaveLength(running.brings.length);
    }),
  );
});

it('says that Nightdokk does not restart only when this is known', () => {
  fc.assert(
    fc.property(version, (running) => {
      const promised = updateContents({ ...running, behind: 1, brings: ['page'] })?.summary.includes('Nightdokk does not restart');
      expect(promised).toBe(running.keeps_running);
    }),
  );
});

it('says that only the page changes when nothing else does', () => {
  fc.assert(
    fc.property(version, (running) => {
      const onlyPage = running.brings.length === 1 && running.brings[0] === 'page';
      expect(updateContents({ ...running, behind: 1 })?.summary.startsWith('Only the page')).toBe(onlyPage);
    }),
    { examples: [[{ ...RUNNING, brings: ['page'] }]] },
  );
});
