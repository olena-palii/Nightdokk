import { formatTokens, formatUsd, runTotals } from './format';
import type { ProviderId, Run, RunBudget, RunLimits } from './types';

export const DEFAULT_RUN_LIMITS: RunLimits = { maxRounds: 7, maxBudgetUsd: 5, maxTokens: 2_000_000 };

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
      summary: 'Hosted checks cannot start: the GitHub Actions minutes ran out. Local checks passed. Accept them for this run?',
      continueLabel: 'Accept local checks',
    };
  }
  return null;
}

function withLocalChecksAccepted(run: Run): Run {
  if (!run.pr) return run;
  return {
    ...run,
    status: { state: 'completed' },
    stage: 'review',
    pr: { ...run.pr, review: 'awaiting_you' },
    now: `Local checks accepted. PR #${String(run.pr.number)} ready for your review`,
    updatedMinAgo: 0,
    steps: run.steps.map((step) => (step.state === 'waiting' ? { ...step, state: 'done' } : step)),
  };
}

export function continuePastLimit(run: Run): Run {
  if (!limitPrompt(run)) return run;
  if (run.status.state === 'waiting_input' && run.status.reason === 'checks_minutes') return withLocalChecksAccepted(run);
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
