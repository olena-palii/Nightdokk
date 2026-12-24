import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { workingRuns } from '@/domain/runCounts';
import { INITIAL_RUNS } from '@/mocks/mockData';
import { WeekTrend } from './WeekTrend';

it('marks each card by its change, so the colour follows better, worse or the same', () => {
  render(<WeekTrend runs={workingRuns(INITIAL_RUNS)} />);
  const trendOf = (question: string) => screen.getByText(question).closest('[data-trend]')?.getAttribute('data-trend');
  for (const question of ['Done first try', 'Rounds per run', 'Tokens per finished run', 'Minutes waiting for you']) {
    const card = screen.getByText(question).closest('[data-trend]');
    const words = card?.textContent ?? '';
    const expected = words.includes(' better than') ? 'better' : words.includes(' worse than') ? 'worse' : 'same';
    expect(trendOf(question)).toBe(expected);
  }
  expect(trendOf('Done first try')).toBe('better');
  expect(trendOf('Minutes waiting for you')).toBe('worse');
});
