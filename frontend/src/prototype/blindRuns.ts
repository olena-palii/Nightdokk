import { reported } from '@/domain/runReports';
import { DEFAULT_RUN_LIMITS, startingBudget } from '@/domain/limits';
import type { Run, RunLimits } from '@/domain/types';
import type { BlindOptionResult, BlindRound, BlindTest } from '@/features/blind-test-data/blindTestTypes';
import { profilePlan } from '@/features/orchestrator-profiles/profiles';
import { createRun } from '@/mocks/createRun';
import { ranOn } from '@/mocks/modelVersions';
import { INITIAL_MODELS } from '@/mocks/models';
import { defaultModel } from '@/domain/models';

function optionRun(test: BlindTest, round: BlindRound, option: BlindOptionResult, limits: RunLimits): Run {
  const variant = test.variants.find((item) => item.id === option.variantId);
  if (!variant) throw new Error(`Missing configuration for ${option.runId}`);
  const done = round.status === 'done';
  const config =
    variant.kind === 'orchestrator'
      ? {
          ...profilePlan(variant.profile, [], defaultModel(INITIAL_MODELS, 'runs', test.projectId)),
          maxRounds: limits.maxRounds,
          budget: startingBudget(limits),
        }
      : { model: variant.model, modelVersion: null, effort: variant.effort, workflow: null, steps: [], stage: 'work' as const };
  const run = createRun({
    id: option.runId,
    kind: variant.kind,
    ...config,
    category: 'blind_test',
    projectId: test.projectId,
    title: `Blind test: ${test.title} · R${String(round.roundNumber)}`,
    status: { state: 'running' },
    now: round.prompt,
    branch: `blind/${option.runId}`,
    worktree: `~/Projects/worktrees/${test.projectId}/${option.runId}`,
    elapsedSec: option.elapsedSec,
    review: {
      summary: option.summary,
      criteria: [],
      blocks: [{ kind: 'text', title: 'Changes', body: option.output }],
    },
  });
  const ran = ranOn(run, option.modelVersions);
  return done ? finishBlindRun(ran) : ran;
}

export function finishBlindRun(run: Run): Run {
  return {
    ...reported(run, 'finished'),
    status: { state: 'completed' },
    stage: 'review',
    now: 'Completed blind-test round',
    updatedMinAgo: 0,
    steps: run.steps.map((step) => ({ ...step, state: 'done', attempts: 1 })),
  };
}

export function blindRuns(test: BlindTest, limits: RunLimits = DEFAULT_RUN_LIMITS) {
  return test.rounds.flatMap((round) => round.options.map((option) => optionRun(test, round, option, limits)));
}
