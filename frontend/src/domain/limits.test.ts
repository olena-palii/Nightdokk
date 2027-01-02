import { describe, expect, it } from 'vitest';
import { createRun } from '@/mocks/createRun';
import { continuePastLimit, DEFAULT_RUN_LIMITS, limitPrompt, startingBudget } from './limits';
import type { Run } from './types';

const loop = { from: 'verify', to: 'work', reason: 'Tests failed', atMin: 10 } as const;
const run = (seed: Partial<Run>): Run =>
  createRun({
    id: 'run-1',
    projectId: 'nightdokk',
    title: 'Example',
    model: 'claude-sonnet',
    effort: 'medium',
    branch: 'fix/example',
    now: '',
    status: { state: 'running' },
    stage: 'work',
    ...seed,
  });

describe('run limits', () => {
  it('starts every run with the tokens and the time of Settings', () => {
    expect(startingBudget(DEFAULT_RUN_LIMITS)).toEqual({ tokens: 3_000_000, minutes: 180 });
  });

  it('asks for one more round at the round limit, and gives it', () => {
    const stopped = run({ status: { state: 'waiting_input', reason: 'round_limit' }, maxRounds: 2, loops: [loop, loop] });
    expect(limitPrompt(stopped)).toEqual({
      summary: 'Round limit reached: 2 of 2 rounds used. Continue with one more round?',
      continueLabel: 'Continue with one more round',
    });
    expect(continuePastLimit(stopped)).toMatchObject({ status: { state: 'running' }, maxRounds: 3 });
  });

  it.each([
    [
      'cost_limit',
      'Token limit reached: 900k tokens of 800k tokens used.',
      'Raise to 1.60M tokens and continue',
      { tokens: 1_600_000, minutes: 60 },
    ],
    ['time_limit', 'Time limit reached: 1h 5m of 1h used.', 'Raise to 2h and continue', { tokens: 800_000, minutes: 120 }],
  ] as const)('doubles the limit that stopped a run: %s', (reason, reached, continueLabel, raised) => {
    const step = {
      id: 's1',
      stage: 'work',
      label: 'Build',
      model: 'claude-sonnet',
      modelVersion: null,
      effort: 'medium',
      agent: 'coder',
      state: 'done',
      attempts: 1,
      minutes: 65,
      tokens: 900_000,
      costUsd: 5.1,
    } as const;
    const stopped = run({ status: { state: 'waiting_input', reason }, budget: { tokens: 800_000, minutes: 60 }, steps: [step] });
    expect(limitPrompt(stopped)).toEqual({ summary: `${reached} Raise the limit and continue?`, continueLabel });
    expect(continuePastLimit(stopped).budget).toEqual(raised);
  });

  it('leaves runs that did not stop at a limit alone', () => {
    const asking = run({ status: { state: 'waiting_input', reason: 'question' } });
    expect(limitPrompt(asking)).toBeNull();
    expect(continuePastLimit(asking)).toBe(asking);
  });

  it('asks whether to go on without CI when it cannot start, and starts the agent review if so', () => {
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
      summary: 'CI cannot start: the GitHub Actions minutes ran out. Continue this run without it?',
      continueLabel: 'Continue without CI',
    });
    const accepted = continuePastLimit(stopped);
    expect(accepted.status).toEqual({ state: 'running' });
    expect(accepted.stage).toBe('review');
    expect(accepted.pr?.review).toBe('none');
    expect(accepted.now).toBe('Continuing without CI. Agent review started');
    expect(accepted.loops).toEqual(stopped.loops);
    expect(limitPrompt(accepted)).toBeNull();
  });
});
