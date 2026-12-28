import fc from 'fast-check';
import { expect, it } from 'vitest';
import {
  afterAnswer,
  afterLeaving,
  afterPress,
  afterPressAnswer,
  afterRefusal,
  afterSilence,
  canStart,
  isStarting,
  isSilentForLong,
  needsReload,
  NOTHING_READ,
  viewOf,
  type Installation,
  type Reading,
} from './installation';

const UNDER_WAY = ['preparing', 'switching'];
const commit = fc.constantFrom('aaaaaaa', 'bbbbbbb');
const installation = fc.record({
  phase: fc.constantFrom('none', 'preparing', 'switching', 'stuck', 'done', 'already_running', 'failed'),
  step: fc.option(fc.string()),
  short_commit: fc.option(commit),
  problem: fc.option(fc.string()),
  blocked: fc.option(fc.string()),
  running_commit: fc.option(commit),
  start_again: fc.boolean(),
  run: fc.option(fc.constantFrom('one', 'two')),
  image_command: fc.constantFrom(null, 'npm run image:build'),
  last_update: fc.constant(null),
  never_updated: fc.boolean(),
}) satisfies fc.Arbitrary<Installation>;

const idle = installation.filter(({ phase }) => !UNDER_WAY.includes(phase));
const read = (last: Installation) => afterAnswer(NOTHING_READ, last);
const isNewRun = (before: Installation, { phase, run }: Installation) => UNDER_WAY.includes(phase) || (run !== null && run !== before.run);

it('calls silence a restart only during an update, counted from its beginning', () => {
  fc.assert(
    fc.property(installation, fc.array(fc.nat(), { minLength: 1 }), (last, times) => {
      const silent = times.reduce((reading, now) => afterSilence(reading, 'no answer', now), read(last));
      expect(viewOf(silent)).toEqual(
        UNDER_WAY.includes(last.phase) ? { status: 'restarting', since: times[0] } : { status: 'unavailable', reason: 'no answer' },
      );
    }),
  );
});

it('counts a silence again after the page was left, and still knows about the update', () => {
  fc.assert(
    fc.property(installation, (last) => {
      const back = afterLeaving(afterSilence(read(last), 'no answer', 1));
      expect(viewOf(back)).toEqual(UNDER_WAY.includes(last.phase) ? { status: 'ready', value: last } : { status: 'loading' });
      expect(canStart(viewOf(back))).toBe(false);
      expect(viewOf(afterSilence(back, 'no answer', 900_000))).toEqual(viewOf(afterSilence(read(last), 'no answer', 900_000)));
    }),
  );
});

it('shows the reason of a refusal, and the state again after the next answer', () => {
  fc.assert(
    fc.property(installation, installation, (last, next) => {
      const refused = afterRefusal(afterSilence(read(last), 'no answer', 1), 'no node');
      expect(viewOf(refused)).toEqual({ status: 'unavailable', reason: 'no node' });
      expect(viewOf(afterAnswer(refused, next))).toEqual({ status: 'ready', value: next });
    }),
  );
});

it('starts nothing while an update is under way, blocked or unknown', () => {
  expect(canStart(viewOf(NOTHING_READ))).toBe(false);
  fc.assert(
    fc.property(installation, (last) => {
      expect(canStart(viewOf(read(last)))).toBe(last.blocked === null && !UNDER_WAY.includes(last.phase));
      expect(canStart(viewOf(afterSilence(read(last), 'no answer', 1)))).toBe(false);
    }),
  );
});

it('keeps what was read after a press when it shows a new run, and otherwise waits for the next read', () => {
  fc.assert(
    fc.property(idle, installation, fc.option(fc.constant('lost')), fc.boolean(), (before, during, problem, leaves) => {
      const seen = afterAnswer(afterPress(read(before)), during);
      const pressed = leaves ? afterLeaving(seen) : seen;
      expect(isStarting(pressed)).toBe(!isNewRun(before, during));
      const answered = afterPressAnswer(pressed, problem);
      expect(isStarting(answered)).toBe(!isNewRun(before, during) && problem === null);
      expect(isStarting(afterAnswer(answered, before))).toBe(false);
      expect(viewOf(answered)).toEqual(
        isNewRun(before, during) ? viewOf(leaves ? afterLeaving(read(during)) : read(during)) : { status: 'loading' },
      );
      expect(answered.press?.problem ?? null).toBe(isNewRun(before, during) ? null : problem);
    }),
  );
});

it('counts a silence right after an accepted press as a restart, also after the page was left', () => {
  fc.assert(
    fc.property(idle, fc.boolean(), (before, leaves) => {
      const accepted = afterPressAnswer(afterPress(read(before)), null);
      const silent = afterSilence(afterSilence(leaves ? afterLeaving(accepted) : accepted, 'no answer', 1), 'no answer', 2);
      expect(viewOf(silent)).toEqual({ status: 'restarting', since: 1 });
      expect(viewOf(afterAnswer(silent, before))).toEqual({ status: 'ready', value: before });
    }),
  );
});

it('keeps the last answer whatever happens after it while the page is open', () => {
  const event = fc.constantFrom<(reading: Reading) => Reading>(
    afterPress,
    (reading) => afterPressAnswer(reading, null),
    (reading) => afterPressAnswer(reading, 'lost'),
    (reading) => afterRefusal(reading, 'no node'),
    (reading) => afterSilence(reading, 'no answer', 1),
  );
  fc.assert(
    fc.property(installation, fc.array(event), (last, events) => {
      expect(events.reduce((reading, after) => after(reading), read(last)).last).toEqual(last);
    }),
  );
});

it('says that a start is not known until a new run is read, also after the page was left', () => {
  fc.assert(
    fc.property(idle, fc.array(installation), fc.boolean(), (before, reads, leaves) => {
      const lost = afterPressAnswer(afterPress(read(before)), 'lost');
      const kept = reads.reduce(afterAnswer, leaves ? afterLeaving(lost) : lost);
      const known = reads.some((next) => isNewRun(before, next));
      expect(kept.press?.problem ?? null).toBe(known ? null : 'lost');
    }),
  );
});

it('reloads for another version once, and never during an update', () => {
  fc.assert(
    fc.property(fc.option(commit), installation, (first, answer) => {
      const reloads = needsReload(first, answer);
      const known = first !== null && answer.running_commit !== null;
      expect(reloads).toBe(known && first !== answer.running_commit && !UNDER_WAY.includes(answer.phase));
      expect(needsReload(answer.running_commit, answer)).toBe(false);
    }),
  );
});

it('calls a silence long after five minutes', () => {
  expect(isSilentForLong(1_000, 300_999)).toBe(false);
  expect(isSilentForLong(1_000, 301_000)).toBe(true);
});
