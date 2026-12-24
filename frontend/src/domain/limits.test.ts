import { describe, expect, it } from 'vitest';
import { createRun } from '@/mocks/createRun';
import { continuePastLimit, DEFAULT_RUN_LIMITS, limitPrompt, startingBudget } from './limits';
import type { Run } from './types';

const loop = { from: 'verify', to: 'implement', reason: 'Tests failed', atMin: 10 } as const;
const run = (seed: Partial<Run>): Run =>
  createRun({
    id: 'run-1',
    projectId: 'nightdokk',
    title: 'Example',
    model: 'claude-sonnet-5-5',
    effort: 'medium',
    branch: 'fix/example',
    now: '',
    status: { state: 'running' },
    stage: 'implement',
    ...seed,
  });

describe('run limits', () => {
  it('starts runs with a dollar budget where the provider has prices, else with tokens', () => {
    expect(startingBudget(DEFAULT_RUN_LIMITS, 'claude')).toEqual({ unit: 'usd', max: 5 });
    expect(startingBudget(DEFAULT_RUN_LIMITS, 'codex')).toEqual({ unit: 'tokens', max: 2_000_000 });
  });

  it('asks for one more round at the round limit, and gives it', () => {
    const stopped = run({ status: { state: 'waiting_input', reason: 'round_limit' }, maxRounds: 2, loops: [loop, loop] });
    expect(limitPrompt(stopped)).toEqual({
      summary: 'Round limit reached: 2 of 2 rounds used. Continue with one more round?',
      continueLabel: 'Continue with one more round',
    });
    expect(continuePastLimit(stopped)).toMatchObject({ status: { state: 'running' }, maxRounds: 3 });
  });

  it('offers a budget one step higher at the budget limit', () => {
    const steps = [
      {
        id: 's1',
        stage: 'implement',
        label: 'Build',
        model: 'claude-sonnet-5-5',
        effort: 'medium',
        agent: 'coder',
        state: 'done',
        attempts: 1,
        minutes: 9,
        tokens: 900_000,
        costUsd: 5.1,
      },
    ] as const;
    const stopped = run({ status: { state: 'waiting_input', reason: 'cost_limit' }, budget: { unit: 'usd', max: 5 }, steps: [...steps] });
    expect(limitPrompt(stopped)?.summary).toBe('Budget reached: $5.10 of $5.00 used. Raise the limit and continue?');
    expect(limitPrompt(stopped)?.continueLabel).toBe('Raise to $10.00 and continue');
    expect(continuePastLimit(stopped).budget).toEqual({ unit: 'usd', max: 10 });
  });

  it('leaves runs that did not stop at a limit alone', () => {
    const asking = run({ status: { state: 'waiting_input', reason: 'question' } });
    expect(limitPrompt(asking)).toBeNull();
    expect(continuePastLimit(asking)).toBe(asking);
  });

  it('asks whether local checks are enough when hosted checks cannot start, and opens the review when they are', () => {
    const pr = {
      number: 7,
      title: 'Example',
      state: 'open',
      checks: { passed: 0, failed: 0, pending: 6 },
      review: 'none',
      conflict: false,
      unresolvedComments: 0,
      unavailableReason: null,
    } as const;
    const stopped = run({ status: { state: 'waiting_input', reason: 'checks_minutes' }, stage: 'ci', pr });
    expect(limitPrompt(stopped)).toEqual({
      summary: 'Hosted checks cannot start: the GitHub Actions minutes ran out. Local checks passed. Accept them for this run?',
      continueLabel: 'Accept local checks',
    });
    const accepted = continuePastLimit(stopped);
    expect(accepted.status).toEqual({ state: 'completed' });
    expect(accepted.stage).toBe('review');
    expect(accepted.pr?.review).toBe('awaiting_you');
    expect(accepted.now).toBe('Local checks accepted. PR #7 ready for your review');
    expect(accepted.loops).toEqual(stopped.loops);
    expect(limitPrompt(accepted)).toBeNull();
  });
});
