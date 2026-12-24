import fc from 'fast-check';
import { expect, it } from 'vitest';
import { INITIAL_RUNS } from '@/mocks/mockData';
import { byAttention } from './format';
import { eventTrouble, runTrouble } from './runTrouble';
import { waitingReasons, type Run, type RunStatus, type StreamEvent } from './types';

const status: fc.Arbitrary<RunStatus> = fc.oneof(
  fc.constantFrom(...waitingReasons).map((reason) => ({ state: 'waiting_input' as const, reason })),
  fc.constantFrom('failed' as const, 'running' as const, 'queued' as const, 'cancelled' as const).map((state) => ({ state })),
);
const event: fc.Arbitrary<StreamEvent> = fc.record({
  stage: fc.constant('implement' as const),
  minutesAgo: fc.nat(500),
  at: fc.constant('09:00:00'),
  text: fc.string({ minLength: 1 }),
  kind: fc.constantFrom('text' as const, 'warn' as const, 'error' as const, 'done' as const),
});
const run: fc.Arbitrary<Run> = fc
  .record({ base: fc.constantFrom(...INITIAL_RUNS), status, stream: fc.array(event, { maxLength: 6 }), now: fc.string({ minLength: 1 }) })
  .map(({ base, ...fields }) => ({ ...base, ...fields, pr: null }));

it('names a trouble for every run that failed or waits, and for no other', () => {
  fc.assert(
    fc.property(run, (item) => {
      const trouble = runTrouble(item);
      const expected = { failed: 'danger', waiting_input: 'attention' }[item.status.state as string];
      expect(trouble?.tone).toBe(expected);
      if (trouble) expect(trouble.text.length).toBeGreaterThan(0);
    }),
  );
});

it('gives the last recorded error as the reason of a failed run', () => {
  fc.assert(
    fc.property(run, (item) => {
      const errors = item.stream.filter((entry) => eventTrouble(entry) === 'danger');
      const failed: Run = { ...item, status: { state: 'failed' } };
      expect(runTrouble(failed)?.text).toBe(errors.at(-1)?.text ?? item.now);
    }),
  );
});

it('lists every failed run before the runs that wait, and those before the rest', () => {
  const rank = (item: Run) => ['danger', 'attention'].indexOf(runTrouble(item)?.tone ?? '') + 1 || 3;
  fc.assert(
    fc.property(fc.array(run, { maxLength: 12 }), (runs) => {
      const ranks = [...runs].sort(byAttention).map(rank);
      expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
    }),
  );
});
