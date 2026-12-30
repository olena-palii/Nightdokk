import { expect, it } from 'vitest';
import { INITIAL_RUNS } from '@/mocks/mockData';
import { withApprovedPlan } from './planning';

it('drops the steps of a skipped stage and keeps the others when you approve a plan', () => {
  const run = INITIAL_RUNS.find(({ steps }) => ['reproduce', 'implement'].every((stage) => steps.some((step) => step.stage === stage)));
  if (!run) throw new Error('The mocks need a run with steps to reproduce and to implement');
  const stages = withApprovedPlan(run, ['reproduce']).steps.map(({ stage }) => stage);
  expect(stages).toContain('implement');
  expect(stages).not.toContain('reproduce');
});
