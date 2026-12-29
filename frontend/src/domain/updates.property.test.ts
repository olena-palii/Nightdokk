import fc from 'fast-check';
import { expect, it } from 'vitest';
import { commitTitle, updateContents, versionLabel, versionNote, type ChangeKind, type RunningVersion, type UpdateState } from './updates';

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
      expect(versionNote(running)?.includes('were changed') ?? false).toBe(running.has_local_changes);
    }),
  );
});

it('describes the last check without a remote only if a check has worked', () => {
  fc.assert(
    fc.property(version, (running) => {
      const note = versionNote({ ...running, state: 'no_remote' });
      expect(note?.includes('At the last successful check')).toBe(running.checked_at !== null);
    }),
  );
});

it('says that a version with changed files has every commit of main', () => {
  expect(versionNote({ ...RUNNING, state: 'local_changes', behind: 0, has_local_changes: true })).toBe(
    'This version has every commit of main. The files of this version were changed after its commit.',
  );
});

it('still names the own commits of this version after a failed check', () => {
  fc.assert(
    fc.property(version, (running) => {
      const note = versionNote({ ...running, state: 'check_failed' }) ?? '';
      expect(note.includes('that main does not have')).toBe(running.checked_at !== null && running.ahead > 0);
    }),
    { examples: [[{ ...RUNNING, ahead: 2, checked_at: '2026-01-01T10:00:00Z' }], [{ ...RUNNING, ahead: 2 }], [RUNNING]] },
  );
});

it('sends someone to the computer only for the scripts of npm start', () => {
  fc.assert(
    fc.property(version, (running) => {
      const contents = updateContents(running);
      expect(contents === null).toBe(running.behind === 0);
      if (contents === null) return;
      const needed = running.brings.includes('start_scripts');
      expect(contents.atComputer !== null).toBe(needed);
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

it('says that only the interface changes when nothing else does', () => {
  fc.assert(
    fc.property(version, (running) => {
      const onlyPage = running.brings.length === 1 && running.brings[0] === 'page';
      expect(updateContents({ ...running, behind: 1 })?.summary.startsWith('Only the interface')).toBe(onlyPage);
    }),
    { examples: [[{ ...RUNNING, brings: ['page'] }]] },
  );
});

it.each<[ChangeKind[], string]>([
  [[], 'Nightdokk itself does not change, only files such as documentation or tests.'],
  [['code'], 'Only the server changes.'],
  [['start_scripts'], 'Only the start scripts change.'],
  [['page', 'code'], 'The interface and the server change.'],
  [['page', 'code', 'migration'], 'The interface, the server and the database change.'],
  [['packages', 'image'], 'The installed packages and the agent image change.'],
])('names what changes: %j', (brings, sentence) => {
  const restarts = brings.length === 0 || brings[0] === 'start_scripts' ? '' : ' Nightdokk restarts by itself.';
  const slower = brings.includes('image') ? ' The update can take several minutes longer.' : '';
  const summary = updateContents({ ...RUNNING, behind: 1, brings, keeps_running: false })?.summary;
  expect(summary).toBe(`${sentence}${restarts}${slower}`);
});

it.each([
  ['feat(navigation): return to the same page (#138)', 'Return to the same page (#138)'],
  ['fix!: drop the old field', 'Drop the old field'],
  ['Merge branch: a note', 'Merge branch: a note'],
])('shows the title %j without its technical start', (title, shown) => {
  expect(commitTitle(title)).toBe(shown);
});
