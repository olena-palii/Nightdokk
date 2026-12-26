import { expect, it } from 'vitest';
import { INITIAL_RUNS } from '@/mocks/mockData';
import { cohortModelOptions, modelChoice, modelValue } from './cohortModels';
import { cohortNames } from './cohortName';
import { EMPTY_COHORT_FILTER } from './cohortTypes';

it('offers each family and then the exact versions that ran, newest first', () => {
  const labels = cohortModelOptions('claude', INITIAL_RUNS, EMPTY_COHORT_FILTER).map((option) => option.label);
  expect(labels).toEqual(['All models', 'Opus', 'Opus 5.6', 'Opus 5.5', 'Sonnet', 'Sonnet 5.6', 'Sonnet 5.5', 'Haiku', 'Haiku 5.5']);
});

it('keeps the family and the version through the value of the menu', () => {
  for (const value of ['all', 'claude-opus', 'claude-opus@5.5']) expect(modelValue(modelChoice(value))).toBe(value);
  expect(modelChoice('claude-opus@5.5')).toEqual({ model: 'claude-opus', modelVersion: '5.5' });
});

it('names two compared versions of one family apart', () => {
  const opus = { ...EMPTY_COHORT_FILTER, model: 'claude-opus' } as const;
  expect(cohortNames({ ...opus, modelVersion: '5.6' }, { ...opus, modelVersion: '5.5' })).toEqual(['Opus 5.6', 'Opus 5.5']);
});

it('keeps the chosen version in the menu when no shown run has it', () => {
  const chosen = { model: 'claude-opus', modelVersion: '5.5' } as const;
  expect(cohortModelOptions('claude', [], chosen).map((option) => option.label)).toContain('Opus 5.5');
});
