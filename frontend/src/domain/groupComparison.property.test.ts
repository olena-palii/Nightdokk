import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { compareGroups, COMPARISON_AXIS_IDS, gateSkipped, isFinishedRun, MIN_COMPARED_RUNS, passedGate } from './groupComparison';
import { RUN_STAGES } from './orchestratorRuns';
import { stageIds, type Run, type RunAgentName } from './types';
import { INITIAL_RUNS } from '@/mocks/mockData';

const [seed] = INITIAL_RUNS;
if (!seed) throw new Error('No seed run');

const stage = fc.constantFrom(...stageIds);
const gate = fc.constantFrom('work' as const, 'checks' as const, 'agent_review' as const);
const names: RunAgentName[] = ['Cove', 'Fern', 'Nori'];
const run: fc.Arbitrary<Run> = fc
  .record({
    agent: fc.constantFrom(...names),
    status: fc.constantFrom<Run['status']>({ state: 'completed' }, { state: 'failed' }, { state: 'running' }, { state: 'cancelled' }),
    stage,
    skippedStages: fc.subarray([...stageIds]),
    loops: fc.array(
      fc.record({ from: stage, to: fc.constant('implement' as const), reason: fc.constant('try again'), atMin: fc.nat(500) }),
      { maxLength: 3 },
    ),
    events: fc.array(fc.record({ atMin: fc.nat(500), kind: fc.constantFrom('ask' as const, 'reply' as const), label: fc.constant('a') }), {
      maxLength: 3,
    }),
    budget: fc.option(fc.record({ unit: fc.constantFrom('usd' as const, 'tokens' as const), max: fc.integer({ min: 1, max: 1000 }) })),
  })
  .map((fields) => ({ ...seed, ...fields }));
const runs = fc.array(run, { maxLength: 16 });

describe('group comparison', () => {
  it('counts every finished run in exactly one group, split by sample size and ordered by it', () => {
    fc.assert(
      fc.property(runs, fc.subarray(names), (given, listed) => {
        const { compared, tooFew } = compareGroups(given, (item) => item.agent, listed);
        const all = [...compared, ...tooFew];
        expect(all.reduce((total, item) => total + item.finished, 0)).toBe(given.filter(isFinishedRun).length);
        expect(new Set(all.map((item) => item.group)).size).toBe(all.length);
        expect(all.map((item) => item.group)).toEqual(expect.arrayContaining(listed));
        expect(compared.every((item) => item.finished >= MIN_COMPARED_RUNS)).toBe(true);
        expect(tooFew.every((item) => item.finished < MIN_COMPARED_RUNS)).toBe(true);
        for (const list of [compared, tooFew]) {
          const sizes = list.map((item) => item.finished);
          expect(sizes).toEqual([...sizes].sort((a, b) => b - a));
        }
      }),
    );
  });

  it('keeps each share between nothing and all of the runs judged', () => {
    fc.assert(
      fc.property(runs, (given) => {
        for (const group of compareGroups(given, (item) => item.agent).compared) {
          expect(group.shares.map((share) => share.axis)).toEqual(COMPARISON_AXIS_IDS);
          for (const { good, of, share } of group.shares) {
            expect(good).toBeGreaterThanOrEqual(0);
            expect(good).toBeLessThanOrEqual(of);
            expect(of).toBeLessThanOrEqual(group.finished);
            expect(share).toBe(of === 0 ? null : good / of);
          }
        }
      }),
    );
  });

  it('never passes a skipped gate, and a passed gate means every earlier gate that ran was passed', () => {
    fc.assert(
      fc.property(run, gate, gate, (given, first, second) => {
        if (gateSkipped(given, first)) expect(passedGate(given, first)).toBe(false);
        const earlier = RUN_STAGES.indexOf(first) < RUN_STAGES.indexOf(second);
        if (earlier && passedGate(given, second) && !gateSkipped(given, first)) expect(passedGate(given, first)).toBe(true);
      }),
    );
  });
});
