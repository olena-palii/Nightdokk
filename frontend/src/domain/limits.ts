import { formatTokens, formatUsd, runTotals } from './format';
import type { ProviderId, Run, RunBudget, RunLimits } from './types';

export const DEFAULT_RUN_LIMITS: RunLimits = { maxRounds: 7, maxBudgetUsd: 5, maxTokens: 2_000_000, fallbackWaitMin: 30 };

const PRICED_PROVIDERS: ReadonlySet<ProviderId> = new Set(['claude']);

export function startingBudget(limits: RunLimits, provider: ProviderId): RunBudget {
  return PRICED_PROVIDERS.has(provider) ? { unit: 'usd', max: limits.maxBudgetUsd } : { unit: 'tokens', max: limits.maxTokens };
}

const formatBudget = (budget: RunBudget, value: number) => (budget.unit === 'usd' ? formatUsd(value) : `${formatTokens(value)} tokens`);

function raisedBudget(budget: RunBudget): RunBudget {
  return { ...budget, max: budget.max * 2 };
}

export interface LimitPrompt {
  summary: string;
  continueLabel: string;
}

export function limitPrompt(run: Run): LimitPrompt | null {
  if (run.status.state !== 'waiting_input') return null;
  if (run.status.reason === 'round_limit') {
    return {
      summary: `Round limit reached: ${String(run.loops.length)} of ${String(run.maxRounds)} rounds used. Continue with one more round?`,
      continueLabel: 'Continue with one more round',
    };
  }
  if (run.status.reason === 'cost_limit' && run.budget) {
    const { tokens, costUsd } = runTotals(run);
    const spent = run.budget.unit === 'usd' ? costUsd : tokens;
    return {
      summary: `Budget reached: ${formatBudget(run.budget, spent)} of ${formatBudget(run.budget, run.budget.max)} used. Raise the limit and continue?`,
      continueLabel: `Raise to ${formatBudget(run.budget, raisedBudget(run.budget).max)} and continue`,
    };
  }
  if (run.status.reason === 'checks_minutes' && run.pr) {
    return {
      summary: 'CI cannot start: the GitHub Actions minutes ran out. Continue this run without it?',
      continueLabel: 'Continue without CI',
    };
  }
  return null;
}

function withoutChecks(run: Run): Run {
  return {
    ...run,
    status: { state: 'running' },
    stage: 'review',
    now: 'Continuing without CI. Agent review started',
    updatedMinAgo: 0,
    steps: run.steps.map((step) => {
      if (step.state === 'waiting') return { ...step, state: 'done' };
      return step.stage === 'review' && step.state === 'pending' ? { ...step, state: 'running' } : step;
    }),
  };
}

export function continuePastLimit(run: Run): Run {
  if (!limitPrompt(run)) return run;
  if (run.status.state === 'waiting_input' && run.status.reason === 'checks_minutes') return withoutChecks(run);
  const rounds = run.status.state === 'waiting_input' && run.status.reason === 'round_limit';
  return {
    ...run,
    status: { state: 'running' },
    maxRounds: rounds ? run.maxRounds + 1 : run.maxRounds,
    budget: !rounds && run.budget ? raisedBudget(run.budget) : run.budget,
    now: rounds ? 'Continuing with one more round' : 'Continuing with a higher budget',
    updatedMinAgo: 0,
    steps: run.steps.map((step) => (step.state === 'waiting' ? { ...step, state: 'running' } : step)),
  };
}
