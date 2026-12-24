import fc from 'fast-check';
import { expect, it } from 'vitest';
import { INITIAL_RUNS } from '@/mocks/mockData';
import { isListedRun, runCounts, workingRuns } from './runCounts';
import { waitingReasons, type Run, type RunStatus } from './types';

const [seed] = INITIAL_RUNS;
if (!seed) throw new Error('No seed run');

const status: fc.Arbitrary<RunStatus> = fc.oneof(
  fc.record({
    state: fc.constantFrom(
      'queued' as const,
      'provisioning' as const,
      'running' as const,
      'paused_user' as const,
      'completed' as const,
      'failed' as const,
      'cancelled' as const,
    ),
  }),
  fc.record({ state: fc.constant('waiting_input' as const), reason: fc.constantFrom(...waitingReasons) }),
  fc.record({ state: fc.constant('paused_limit' as const), resumeAt: fc.constant('18:00') }),
);
const run: fc.Arbitrary<Run> = fc
  .record({
    status,
    origin: fc.constantFrom('nightdokk' as const, 'claude-desktop' as const, 'terminal' as const, undefined),
    category: fc.constantFrom('manager' as const, 'blind_test' as const, undefined),
    worktreeRemoved: fc.boolean(),
  })
  .map(({ origin, category, ...fields }) => {
    const rest: Run = { ...seed, ...fields };
    delete rest.origin;
    delete rest.category;
    return { ...rest, ...(origin ? { origin } : {}), ...(category ? { category } : {}) };
  });
const runs = fc.array(run, { maxLength: 20 });

it('counts each part as no larger than the whole it belongs to', () => {
  fc.assert(
    fc.property(runs, (list) => {
      const counts = runCounts(list);
      expect(counts.listed).toBeLessThanOrEqual(list.length);
      expect(counts.sessions).toBeLessThanOrEqual(list.length);
      expect(counts.working).toBeLessThanOrEqual(counts.listed);
      expect(counts.running + counts.finished).toBeLessThanOrEqual(counts.working);
      expect(counts.needYou).toBeLessThanOrEqual(counts.working);
    }),
  );
});

it('adds up the counts of two sets of runs taken together', () => {
  fc.assert(
    fc.property(runs, runs, (first, second) => {
      const a = runCounts(first);
      const b = runCounts(second);
      expect(runCounts([...first, ...second])).toEqual({
        listed: a.listed + b.listed,
        working: a.working + b.working,
        running: a.running + b.running,
        finished: a.finished + b.finished,
        sessions: a.sessions + b.sessions,
        needYou: a.needYou + b.needYou,
      });
    }),
  );
});

it('picks working runs from the listed ones in their original order', () => {
  fc.assert(
    fc.property(runs, (list) => {
      const working = workingRuns(list);
      expect(working.every(isListedRun)).toBe(true);
      expect(list.filter((item) => working.includes(item))).toEqual(working);
      expect(workingRuns(working)).toEqual(working);
    }),
  );
});
