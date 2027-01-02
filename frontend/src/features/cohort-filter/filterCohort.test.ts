import { expect, it } from 'vitest';
import { runTotals } from '@/domain/format';
import { INITIAL_RUNS } from '@/mocks/mockData';
import { EMPTY_COHORT_FILTER, type CohortFilter } from './cohortTypes';
import { filterCohort } from './filterCohort';
import { fittingPart } from '@/domain/modelWork';

const switched = INITIAL_RUNS.filter((run) => run.id === 'run-126');
const tokens = (choice: Partial<CohortFilter>) => {
  const filter = { ...EMPTY_COHORT_FILTER, ...choice };
  return filterCohort(switched, filter).map((run) => runTotals(fittingPart(run, filter)).tokens);
};

it('counts each step for the model that did it, also when the fallback took over', () => {
  expect(tokens({})).toEqual([274_000]);
  expect(tokens({ model: 'claude-sonnet' })).toEqual([64_000]);
  expect(tokens({ model: 'gpt-sol' })).toEqual([210_000]);
  expect(tokens({ provider: 'codex', effort: 'medium' })).toEqual([210_000]);
  expect(tokens({ model: 'claude-opus' })).toEqual([]);
});

it('keeps the whole run for its results and counts the time of the fitting steps only', () => {
  const filter = { ...EMPTY_COHORT_FILTER, model: 'gpt-sol' as const };
  const [run] = filterCohort(switched, filter);
  const fitting = switched[0]?.steps.filter((step) => step.model === 'gpt-sol' && step.state !== 'pending') ?? [];
  expect(run).toBe(switched[0]);
  expect(run && fittingPart(run, filter).elapsedSec).toBe(fitting.reduce((sum, step) => sum + step.minutes, 0) * 60);
});
