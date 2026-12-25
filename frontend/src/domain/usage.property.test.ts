import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { PAST_RUNS } from '@/mocks/pastRuns';
import type { Run, RunStatus } from './types';
import { addUsage, reviewRejections, runAverages, type Usage } from './usage';

const [seed] = PAST_RUNS as [Run, ...Run[]];
const [seedStep] = seed.steps as [Run['steps'][number], ...Run['steps']];

const row = fc.record({
  runId: fc.constantFrom('run-1', 'run-2', 'run-3'),
  day: fc.constant('2026-12-01'),
  name: fc.constantFrom('coder', 'review'),
  version: fc.integer({ min: 1, max: 3 }),
  tokens: fc.nat(100_000),
  events: fc.nat(100),
  errors: fc.nat(10),
  reviewRejections: fc.nat(5),
  issues: fc.constant<Usage['issues']>([]),
});
const loop = fc.record({
  from: fc.constantFrom('verify' as const, 'review' as const),
  to: fc.constant('implement' as const),
  reason: fc.constant('Sent back'),
  atMin: fc.nat(500),
  byOwner: fc.constantFrom(true as const, undefined),
});
const run = fc
  .record({
    status: fc.constantFrom<RunStatus>({ state: 'completed' }, { state: 'failed' }, { state: 'running' }),
    loops: fc.array(loop, { maxLength: 5 }),
    tokens: fc.array(fc.nat(500_000), { maxLength: 4 }),
    elapsedSec: fc.nat(100_000),
  })
  .map(({ status, loops, tokens, elapsedSec }): Run => ({
    ...seed,
    status,
    loops: loops.map(({ byOwner, ...item }) => (byOwner ? { ...item, byOwner } : item)),
    steps: tokens.map((value) => ({ ...seedStep, state: 'done', tokens: value })),
    elapsedSec,
  }));
const total = (values: number[]) => values.reduce((sum, value) => sum + value, 0);

describe('usage', () => {
  it('keeps one row per run and definition without losing tokens, events or errors', () => {
    fc.assert(
      fc.property(fc.array(row, { maxLength: 20 }), (input) => {
        const rows: Usage[] = [];
        for (const item of input) addUsage(rows, { ...item });
        expect(rows.map((item) => `${item.runId} ${item.name}`)).toEqual([...new Set(input.map((item) => `${item.runId} ${item.name}`))]);
        for (const field of ['tokens', 'events', 'errors'] as const) {
          expect(total(rows.map((item) => item[field]))).toBe(total(input.map((item) => item[field])));
        }
      }),
    );
  });

  it('counts only returns by agent review as rejections', () => {
    const back = { to: 'implement', reason: 'Sent back', atMin: 1 } as const;
    const loops: Run['loops'] = [
      { ...back, from: 'verify' },
      { ...back, from: 'review' },
      { ...back, from: 'review', atMin: 2 },
      { ...back, from: 'review', byOwner: true },
    ];
    expect(reviewRejections({ ...seed, loops })).toBe(2);
    fc.assert(
      fc.property(run, (item) => {
        const count = reviewRejections(item);
        expect(count).toBeGreaterThanOrEqual(0);
        expect(count).toBeLessThanOrEqual(item.loops.filter((entry) => !entry.byOwner).length);
        expect(reviewRejections({ ...item, loops: item.loops.map((entry) => ({ ...entry, byOwner: true })) })).toBe(0);
      }),
    );
  });

  it('keeps every average between the smallest and largest run and the completion rate a percentage', () => {
    fc.assert(
      fc.property(fc.array(run, { maxLength: 8 }), (input) => {
        const result = runAverages(input);
        expect(result.count).toBe(input.length);
        for (const value of Object.values(result)) expect(Number.isFinite(value)).toBe(true);
        expect(result.completionRate).toBeGreaterThanOrEqual(0);
        expect(result.completionRate).toBeLessThanOrEqual(100);
        if (input.length === 0) return;
        const alone = input.map((item) => runAverages([item]));
        for (const key of ['avgTokens', 'avgRounds', 'avgMinutes', 'avgReviewRejections', 'avgOwnerReturns', 'avgQuestions'] as const) {
          expect(result[key]).toBeGreaterThanOrEqual(Math.min(...alone.map((one) => one[key])));
          expect(result[key]).toBeLessThanOrEqual(Math.max(...alone.map((one) => one[key])));
        }
      }),
    );
  });
});
