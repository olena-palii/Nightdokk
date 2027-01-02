import fc from 'fast-check';
import { expect, it } from 'vitest';
import { INITIAL_RUNS } from '@/mocks/mockData';
import { continuePastLimit, limitPrompt, startingBudget } from './limits';
import { waitingReasons, type Run, type RunBudget, type RunStatus } from './types';

const seed = INITIAL_RUNS.find((run) => run.pr && run.steps.length > 0);
const seedStep = seed?.steps[0];
if (!seed || !seedStep) throw new Error('The mock data has no run with a pull request and steps');

const status: fc.Arbitrary<RunStatus> = fc.oneof(
  fc.constantFrom(...waitingReasons).map((reason) => ({ state: 'waiting_input' as const, reason })),
  fc.constantFrom('running' as const, 'completed' as const).map((state) => ({ state })),
);
const budget: fc.Arbitrary<RunBudget> = fc.record({
  tokens: fc.integer({ min: 1, max: 10_000_000 }),
  minutes: fc.integer({ min: 1, max: 10_000 }),
});
const step = fc.record({
  state: fc.constantFrom('done' as const, 'running' as const, 'waiting' as const, 'pending' as const),
  tokens: fc.nat(5_000_000),
  minutes: fc.nat(1000),
  costUsd: fc.option(fc.double({ min: 0, max: 100, noNaN: true })),
});
const run: fc.Arbitrary<Run> = fc
  .record({
    status,
    budget: fc.option(budget),
    pr: fc.constantFrom(seed.pr, null),
    maxRounds: fc.integer({ min: 1, max: 50 }),
    steps: fc.array(step, { maxLength: 5 }),
  })
  .map(({ steps, ...fields }) => ({ ...seed, ...fields, steps: steps.map((fieldsOfStep) => ({ ...seedStep, ...fieldsOfStep })) }));

it('offers to continue only a run that waits for the owner, and offers it once', () => {
  fc.assert(
    fc.property(run, (waiting) => {
      const next = continuePastLimit(waiting);
      if (!limitPrompt(waiting)) {
        expect(next).toBe(waiting);
        return;
      }
      expect(waiting.status.state).toBe('waiting_input');
      expect(limitPrompt(next)).toBeNull();
      expect(continuePastLimit(next)).toBe(next);
      expect(next.steps).toHaveLength(waiting.steps.length);
      expect(next.steps.map((entry) => entry.state)).not.toContain('waiting');
    }),
  );
});

it('raises at most one limit and never lowers one', () => {
  fc.assert(
    fc.property(run, (waiting) => {
      const next = continuePastLimit(waiting);
      const rounds = next.maxRounds - waiting.maxRounds;
      const tokens = (next.budget?.tokens ?? 0) - (waiting.budget?.tokens ?? 0);
      const minutes = (next.budget?.minutes ?? 0) - (waiting.budget?.minutes ?? 0);
      expect([0, 1]).toContain(rounds);
      expect(Math.min(tokens, minutes)).toBeGreaterThanOrEqual(0);
      expect([rounds, tokens, minutes].filter((raise) => raise > 0).length).toBeLessThanOrEqual(1);
    }),
  );
});

it('gives a new run the tokens and the time that were chosen', () => {
  const limits = fc.record({ maxRounds: fc.nat(), maxTokens: fc.nat(), maxHours: fc.nat(1000), fallbackWaitMin: fc.nat() });
  fc.assert(
    fc.property(limits, (chosen) => {
      expect(startingBudget(chosen)).toEqual({ tokens: chosen.maxTokens, minutes: chosen.maxHours * 60 });
    }),
  );
});
