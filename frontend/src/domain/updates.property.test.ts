import fc from 'fast-check';
import { expect, it } from 'vitest';
import {
  afterAnswer,
  afterSilence,
  isUnderWay,
  nextLook,
  NOTHING_KNOWN,
  progressText,
  showsUpdate,
  versionLabel,
  versionNote,
  whyNoUpdate,
  type Installation,
  type RunningVersion,
  type UpdateState,
} from './updates';

const OTHER_STATES: UpdateState[] = ['checking', 'behind', 'diverged', 'local_changes', 'no_remote', 'check_failed', 'unknown_version'];

const installation = fc.record({
  phase: fc.constantFrom<Installation['phase']>('none', 'preparing', 'switching', 'stuck', 'done', 'failed'),
  step: fc.option(fc.constant('downloading')),
  short_commit: fc.option(fc.constant('abcdef0')),
  problem: fc.option(fc.string()),
  finished_at: fc.constant(null),
  start_again: fc.option(fc.boolean()),
  build_image: fc.option(fc.boolean()),
  blocked: fc.option(fc.constant('A reason')),
}) satisfies fc.Arbitrary<Installation>;

const version = fc.record({
  state: fc.constantFrom<UpdateState>('up_to_date', ...OTHER_STATES),
  commit: fc.constant('0123456789'),
  short_commit: fc.constant('0123456'),
  has_local_changes: fc.boolean(),
  ahead: fc.nat(),
  behind: fc.nat(),
  missing: fc.constant([]),
  checked_at: fc.option(fc.constant('2026-01-01T10:00:00Z')),
  installation,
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

it('takes silence for a restart only while an update is under way, and for as long as it lasts', () => {
  fc.assert(
    fc.property(version, fc.nat(), fc.nat(), (running, first, more) => {
      const silent = afterSilence(afterSilence(afterAnswer(running), 'gone', first), 'gone', first + more);
      if (isUnderWay(running)) expect(silent).toEqual({ version: { status: 'ready', value: running }, silentSince: first });
      else expect(silent.version).toEqual({ status: 'unavailable', reason: 'gone' });
      expect(afterAnswer(running).silentSince).toBeNull();
    }),
  );
});

it('looks more often during an update than at rest', () => {
  fc.assert(
    fc.property(version, (running) => {
      expect(nextLook(afterAnswer(running)) <= 1_000).toBe(isUnderWay(running));
    }),
  );
  expect(nextLook(afterSilence(NOTHING_KNOWN, 'gone', 0))).toBeLessThan(10_000);
});

it('asks to look at the computer only after a long silence', () => {
  fc.assert(
    fc.property(version, fc.nat({ max: 600_000 }), (running, silence) => {
      const text = progressText(running, 0, silence);
      expect(text.includes('on the computer')).toBe(silence >= 180_000);
      expect(text.includes('is restarting')).toBe(silence < 180_000);
      expect(progressText(running, null, silence)).not.toBe('');
    }),
  );
});

it('says that nothing is missing only when main was compared', () => {
  fc.assert(
    fc.property(version, (running) => {
      const current = { ...running, behind: 0, installation: { ...running.installation, blocked: null } };
      const compared = current.state === 'up_to_date' || current.state === 'local_changes';
      expect(whyNoUpdate(current) === 'There is nothing to install.').toBe(compared);
    }),
  );
});

it('offers an update only with missing commits and nothing in the way, and shows every offer', () => {
  fc.assert(
    fc.property(version, (running) => {
      const offered = whyNoUpdate(running) === null;
      expect(offered).toBe(running.behind > 0 && running.installation.blocked === null);
      if (offered || running.installation.start_again || running.installation.build_image) expect(showsUpdate(running)).toBe(true);
    }),
  );
});
