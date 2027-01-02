import { expect, it } from 'vitest';
import { INITIAL_RUNS } from '@/mocks/mockData';
import { withApprovedPlan } from './planning';

it('drops the steps of a skipped stage and keeps the others when you approve a plan', () => {
  const run = INITIAL_RUNS.find(({ steps }) => ['work', 'review'].every((stage) => steps.some((step) => step.stage === stage)));
  if (!run) throw new Error('The mocks need a run with steps of work and of review');
  const stages = withApprovedPlan({ ...run, skippedStages: ['review'] }).steps.map(({ stage }) => stage);
  expect(stages).toContain('work');
  expect(stages).not.toContain('review');
});
