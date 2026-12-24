import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { PAST_RUNS } from '@/mocks/pastRuns';
import { SPEND_STAGES, stageSpend, TIME_PARTS } from './stageSpend';
import { stageIds, type Run, type RunStatus } from './types';

const [seed] = PAST_RUNS as [Run, ...Run[]];
const [seedStep] = seed.steps as [Run['steps'][number], ...Run['steps']];

const step = fc.record({
  stage: fc.constantFrom(...stageIds),
  state: fc.constantFrom('done' as const, 'failed' as const, 'running' as const, 'pending' as const),
  tokens: fc.nat(500_000),
  minutes: fc.nat(600),
});
const status = fc.constantFrom<RunStatus>({ state: 'completed' }, { state: 'failed' }, { state: 'running' }, { state: 'cancelled' });
const events = fc.array(fc.record({ kind: fc.constantFrom('ask' as const, 'reply' as const), atMin: fc.nat(1000) }), { maxLength: 6 });
const run = fc
  .record({ profile: fc.constantFrom('Careful', 'Fast', 'Double review'), status, steps: fc.array(step, { maxLength: 5 }), events })
  .map(({ profile, status: state, steps, events: asks }): Run => ({
    ...seed,
    profile,
    status: state,
    steps: steps.map((item) => ({ ...seedStep, ...item })),
    events: asks.sort((a, b) => a.atMin - b.atMin).map((event) => ({ ...event, label: event.kind })),
  }));
const runs = fc.array(run, { maxLength: 8 });
const isFinished = (item: Run) => item.status.state === 'completed' || item.status.state === 'failed';
const total = (values: number[]) => values.reduce((sum, value) => sum + value, 0);

describe('stage spend', () => {
  it('counts every finished run and every reached token exactly once', () => {
    fc.assert(
      fc.property(runs, (input) => {
        const rows = stageSpend(input);
        const finished = input.filter(isFinished);
        const reached = finished.flatMap((item) => item.steps).filter((item) => item.state !== 'pending');
        expect(new Set(rows.map((row) => row.profile)).size).toBe(rows.length);
        expect(total(rows.map((row) => row.finished))).toBe(finished.length);
        expect(total(rows.map((row) => row.accepted))).toBe(finished.filter((item) => item.status.state === 'completed').length);
        expect(total(rows.map((row) => row.tokens))).toBe(total(reached.map((item) => item.tokens)));
      }),
    );
  });

  it('adds the stages and time parts up to the totals of each profile', () => {
    fc.assert(
      fc.property(runs, (input) => {
        for (const row of stageSpend(input)) {
          expect(total(SPEND_STAGES.map((stage) => row.tokensByStage[stage]))).toBe(row.tokens);
          expect(total(TIME_PARTS.map((part) => row.minutesByPart[part]))).toBe(row.minutes);
          expect(row.accepted).toBeLessThanOrEqual(row.finished);
          expect(row.tokensPerAccepted === null).toBe(row.accepted === 0);
          expect(row.minutesPerAccepted === null).toBe(row.accepted === 0);
          for (const value of [row.tokens, row.minutes, row.tokensPerAccepted ?? 0, row.minutesPerAccepted ?? 0]) {
            expect(Number.isFinite(value)).toBe(true);
            expect(value).toBeGreaterThanOrEqual(0);
          }
        }
      }),
    );
  });

  it('lists the cheapest profile per accepted run first, whatever order the runs arrive in', () => {
    fc.assert(
      fc.property(runs, (input) => {
        const rows = stageSpend(input);
        const costs = rows.map((row) => row.tokensPerAccepted ?? Number.MAX_VALUE);
        expect(costs).toEqual([...costs].sort((a, b) => a - b));
        expect(stageSpend([...input].reverse())).toEqual(rows);
      }),
    );
  });
});
