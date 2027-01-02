import { expect, it } from 'vitest';
import { runTotals } from '@/domain/format';
import { INITIAL_RUNS } from '@/mocks/mockData';
import { EMPTY_COHORT_FILTER, type CohortFilter } from './cohortTypes';
import { filterCohort } from './filterCohort';

const switched = INITIAL_RUNS.filter((run) => run.id === 'run-126');
const tokens = (choice: Partial<CohortFilter>) =>
  filterCohort(switched, { ...EMPTY_COHORT_FILTER, ...choice }).map((run) => runTotals(run).tokens);

it('counts each step for the model that did it, also when the fallback took over', () => {
  expect(tokens({})).toEqual([274_000]);
  expect(tokens({ model: 'claude-sonnet' })).toEqual([210_000]);
  expect(tokens({ model: 'gpt-sol' })).toEqual([64_000]);
  expect(tokens({ provider: 'codex', effort: 'high' })).toEqual([64_000]);
  expect(tokens({ model: 'claude-opus' })).toEqual([]);
});
