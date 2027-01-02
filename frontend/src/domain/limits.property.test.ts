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
  unit: fc.constantFrom('usd' as const, 'tokens' as const),
  max: fc.integer({ min: 1, max: 10_000_000 }),
});
const step = fc.record({
  state: fc.constantFrom('done' as const, 'running' as const, 'waiting' as const, 'pending' as const),
  tokens: fc.nat(5_000_000),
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
      const money = (next.budget?.max ?? 0) - (waiting.budget?.max ?? 0);
      expect([0, 1]).toContain(rounds);
      expect(money).toBeGreaterThanOrEqual(0);
      expect(rounds > 0 && money > 0).toBe(false);
      expect(next.budget?.unit).toBe(waiting.budget?.unit);
    }),
  );
});

it('starts a budget from the limit that matches its unit', () => {
  const limits = fc.record({ maxRounds: fc.nat(), maxBudgetUsd: fc.nat(), maxTokens: fc.nat(), fallbackWaitMin: fc.nat() });
  fc.assert(
    fc.property(limits, fc.constantFrom('claude' as const, 'codex' as const, 'antigravity' as const), (chosen, provider) => {
      const started = startingBudget(chosen, provider);
      expect(started.max).toBe(started.unit === 'usd' ? chosen.maxBudgetUsd : chosen.maxTokens);
    }),
  );
});
