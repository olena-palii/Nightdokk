import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { dailyEnds, efficiencyMetrics, gateRoad, reasonLabel, RETURN_GATES, waitMinutes, weekTrend } from './efficiency';
import { stageIds, type Run } from './types';
import { INITIAL_RUNS } from '@/mocks/mockData';

const [seed] = INITIAL_RUNS;
if (!seed) throw new Error('No seed run');

const stage = fc.constantFrom(...stageIds);
const status: fc.Arbitrary<Run['status']> = fc.oneof(
  fc.constantFrom<Run['status']>({ state: 'completed' }, { state: 'failed' }, { state: 'running' }, { state: 'queued' }),
  fc.constant<Run['status']>({ state: 'waiting_input', reason: 'question' }),
);
const loop = fc.record(
  {
    from: stage,
    to: fc.constant('implement' as const),
    reason: fc.constantFrom('lint: unused import', 'tests: total is wrong', 'Please rename the field'),
    atMin: fc.nat(500),
    byOwner: fc.constant(true as const),
  },
  { requiredKeys: ['from', 'to', 'reason', 'atMin'] },
);
const events = fc
  .array(fc.record({ atMin: fc.nat(500), kind: fc.constantFrom('ask' as const, 'reply' as const), label: fc.constant('note') }), {
    maxLength: 6,
  })
  .map((items) => [...items].sort((a, b) => a.atMin - b.atMin));
const run: fc.Arbitrary<Run> = fc
  .record({
    status,
    stage,
    events,
    loops: fc.array(loop, { maxLength: 4 }),
    skippedStages: fc.subarray([...stageIds]),
    updatedMinAgo: fc.nat(30_000),
    elapsedSec: fc.nat(100_000),
    tokens: fc.nat(1_000_000),
  })
  .map(({ tokens, ...fields }) => ({
    ...seed,
    ...fields,
    steps: [
      {
        id: 'step',
        label: 'Work',
        model: seed.model,
        effort: seed.effort,
        agent: null,
        state: 'done' as const,
        attempts: 1,
        minutes: 1,
        tokens,
        costUsd: null,
      },
    ],
  }));
const runs = fc.array(run, { maxLength: 8 });

describe('efficiency', () => {
  it('keeps every total within the runs it was counted from', () => {
    fc.assert(
      fc.property(runs, (given) => {
        const metrics = efficiencyMetrics(given);
        expect(metrics.runs).toBe(given.length);
        expect(metrics.finished).toBeLessThanOrEqual(metrics.runs);
        expect(metrics.firstRound).toBeLessThanOrEqual(metrics.finished);
        expect(metrics.finishedTokens).toBeLessThanOrEqual(metrics.tokens);
        expect(metrics.avgRounds).toBeGreaterThanOrEqual(metrics.finished > 0 ? 1 : 0);
        expect(metrics.waitMinutes).toBe(given.reduce((total, item) => total + waitMinutes(item), 0));
        for (const gate of RETURN_GATES) {
          expect(metrics.returns[gate].runs).toBeLessThanOrEqual(metrics.returns[gate].times);
          expect(metrics.returns[gate].runs).toBeLessThanOrEqual(metrics.runs);
        }
      }),
    );
  });

  it('never sends back more runs than reached a gate, and marks only the worst gate as weakest', () => {
    fc.assert(
      fc.property(runs, (given) => {
        const { gates, weakest } = gateRoad(given);
        expect(gates.map((stop) => stop.gate)).toEqual([...RETURN_GATES]);
        for (const stop of gates) {
          expect(stop.sentBack).toBeLessThanOrEqual(stop.reached);
          expect(stop.reached).toBeLessThanOrEqual(given.length);
          expect(stop.times).toBeGreaterThanOrEqual(stop.sentBack);
          expect(stop.share).toBe(stop.reached === 0 ? null : stop.sentBack / stop.reached);
          expect(stop.reason === null).toBe(stop.times === 0);
          expect(stop.reason?.count ?? 0).toBeLessThanOrEqual(stop.times);
        }
        const worst = gates.find((stop) => stop.gate === weakest);
        if (worst) {
          expect(worst.share).toBeGreaterThan(0);
          expect(gates.every((stop) => stop === worst || (stop.share ?? -1) < (worst.share ?? 0))).toBe(true);
        }
      }),
    );
  });

  it('splits runs into separate weeks and days without counting one twice', () => {
    fc.assert(
      fc.property(runs, fc.integer({ min: 1, max: 30 }), (given, days) => {
        const { now, before } = weekTrend(given);
        expect(now.runs + before.runs).toBeLessThanOrEqual(given.length);
        const daily = dailyEnds(given, days);
        expect(daily).toHaveLength(days);
        expect(daily.map((entry) => entry.day)).toEqual([...new Set(daily.map((entry) => entry.day))].sort());
        const ended = daily.reduce((total, entry) => total + entry.firstRound + entry.sentBack + entry.failed, 0);
        expect(ended).toBeLessThanOrEqual(efficiencyMetrics(given).finished);
      }),
    );
  });

  it('shortens a reason once and leaves the short form as it is', () => {
    fc.assert(
      fc.property(fc.string(), (reason) => {
        const label = reasonLabel(reason);
        expect(reason.startsWith(label)).toBe(true);
        expect(reasonLabel(label)).toBe(label);
      }),
    );
  });
});
