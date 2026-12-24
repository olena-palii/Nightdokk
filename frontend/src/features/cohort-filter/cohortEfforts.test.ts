import { describe, expect, it } from 'vitest';
import { cohortEffortOptions, withValidEffort } from './cohortEfforts';
import { EMPTY_COHORT_FILTER } from './cohortTypes';

const values = (options: { value: string }[]) => options.map((option) => option.value);

describe('cohort effort filter', () => {
  it('offers the levels of the chosen model, or of any model of the provider', () => {
    expect(values(cohortEffortOptions({ provider: 'all', model: 'gpt-6.2-sol' }))).toEqual(['all', 'low', 'medium', 'high', 'xhigh']);
    expect(values(cohortEffortOptions({ provider: 'claude', model: 'all' }))).toContain('max');
    expect(values(cohortEffortOptions({ provider: 'codex', model: 'all' }))).not.toContain('max');
  });

  it('clears an effort the chosen model does not take', () => {
    expect(withValidEffort({ ...EMPTY_COHORT_FILTER, model: 'gpt-6.2-sol', effort: 'max' }).effort).toBe('all');
    expect(withValidEffort({ ...EMPTY_COHORT_FILTER, model: 'claude-sonnet-5-5', effort: 'max' }).effort).toBe('max');
  });
});
