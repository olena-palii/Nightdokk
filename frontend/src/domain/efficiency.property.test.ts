import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { efficiencyMetrics, endsByPeriod, gateRoad, periodTrend, RETURN_GATES, waitMinutes } from './efficiency';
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
    unmet: fc.constantFrom('ci' as const, 'conflict' as const, 'comments' as const),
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
        modelVersion: seed.modelVersion,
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

  it('splits all returns between the gates, and those from Checks between its conditions', () => {
    fc.assert(
      fc.property(runs, (given) => {
        const { gates, returns, beforeYou, checks: parts } = gateRoad(given);
        expect(gates.map((stop) => stop.gate)).toEqual([...RETURN_GATES]);
        for (const stop of gates) {
          expect(stop.share).toBe(returns === 0 ? null : stop.times / returns);
        }
        const [checks = 0, agentReview = 0, yours = 0] = gates.map((stop) => stop.times);
        expect(returns).toBe(checks + agentReview + yours);
        expect(beforeYou).toBe(checks + agentReview);
        expect(parts.ci + parts.conflict + parts.comments).toBe(checks);
      }),
    );
  });

  it('splits runs into separate weeks and periods without counting one twice', () => {
    fc.assert(
      fc.property(runs, fc.constantFrom('day' as const, 'week' as const, 'month' as const), (given, period) => {
        const { now, before } = periodTrend(given, 7);
        expect(now.runs + before.runs).toBeLessThanOrEqual(given.length);
        const buckets = endsByPeriod(given, period);
        for (const [index, bucket] of buckets.slice(1).entries()) expect(bucket.start > (buckets[index]?.end ?? '')).toBe(true);
        const ended = buckets.reduce((total, entry) => total + entry.firstRound + entry.sentBack + entry.failed, 0);
        expect(ended).toBeLessThanOrEqual(efficiencyMetrics(given).finished);
      }),
    );
  });
});
