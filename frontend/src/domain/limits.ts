import { formatLimitTime, formatTokens, runTotals } from './format';
import type { Run, RunBudget, RunLimits } from './types';

export const DEFAULT_RUN_LIMITS: RunLimits = { maxRounds: 7, maxTokens: 3_000_000, maxHours: 3, fallbackWaitMin: 30 };

export function startingBudget(limits: RunLimits): RunBudget {
  return { tokens: limits.maxTokens, minutes: limits.maxHours * 60 };
}

const BUDGETS = {
  cost_limit: { key: 'tokens', name: 'Token limit', shown: (value: number) => `${formatTokens(value)} tokens` },
  time_limit: { key: 'minutes', name: 'Time limit', shown: formatLimitTime },
} as const;

function reachedBudget(run: Run) {
  if (run.status.state !== 'waiting_input' || !run.budget) return null;
  const { reason } = run.status;
  return reason === 'cost_limit' || reason === 'time_limit' ? { ...BUDGETS[reason], budget: run.budget } : null;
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
  const reached = reachedBudget(run);
  if (reached) {
    const { key, name, shown, budget } = reached;
    const used = runTotals(run)[key];
    return {
      summary: `${name} reached: ${shown(used)} of ${shown(budget[key])} used. Raise the limit and continue?`,
      continueLabel: `Raise to ${shown(budget[key] * 2)} and continue`,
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
  const reached = reachedBudget(run);
  const rounds = run.status.state === 'waiting_input' && run.status.reason === 'round_limit';
  return {
    ...run,
    status: { state: 'running' },
    maxRounds: rounds ? run.maxRounds + 1 : run.maxRounds,
    budget: reached ? { ...reached.budget, [reached.key]: reached.budget[reached.key] * 2 } : run.budget,
    now: rounds ? 'Continuing with one more round' : 'Continuing with a higher limit',
    updatedMinAgo: 0,
    steps: run.steps.map((step) => (step.state === 'waiting' ? { ...step, state: 'running' } : step)),
  };
}
