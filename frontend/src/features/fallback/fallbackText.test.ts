import { expect, it } from 'vitest';
import { INITIAL_RUNS } from '@/mocks/mockData';
import { fallbackText } from './fallbackText';

const noteOf = (id: string) => {
  const run = INITIAL_RUNS.find((item) => item.id === id);
  if (!run) throw new Error(`Missing run ${id}`);
  return fallbackText(run);
};

it('says which model works or worked as the fallback, and when the same AI reviewed its own change', () => {
  expect(noteOf('run-126')).toBe('GPT-6.2 Sol works as the fallback for Sonnet, which has no limit left.');
  expect(noteOf('run-083')).toMatch(/^GPT-\S+ Sol worked as the fallback for Sonnet, which had no limit left\.$/);
  expect(noteOf('run-080')).toBe(
    'Sonnet 5.5 worked on the review as the fallback for GPT Sol, which had no limit left. The same AI also changed the code. It reviews as another agent, without that conversation.',
  );
  expect(noteOf('run-127')).toBeNull();
});

it('warns when the AI that changed the code also reviewed it as the fallback', () => {
  const run = INITIAL_RUNS.find((item) => item.id === 'run-126');
  if (!run) throw new Error('Missing run run-126');
  const [, work] = run.steps;
  if (!work) throw new Error('Missing step');
  const review = { ...work, id: 's3', stage: 'review' as const, state: 'done' as const };
  expect(fallbackText({ ...run, steps: [work, review] })).toContain(
    'The same AI also changed the code. It reviews as another agent, without that conversation.',
  );
  expect(fallbackText({ ...run, steps: [review] })).not.toContain('The same AI');
});
