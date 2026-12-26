import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { workingRuns } from '@/domain/runCounts';
import { INITIAL_RUNS } from '@/mocks/mockData';
import { WeekTrend } from './WeekTrend';

const card = (question: string) => {
  const found = screen.getByText(question).closest<HTMLElement>('[data-trend]');
  if (!found) throw new Error(`No card ${question}`);
  return found;
};

it('shows last week, this week and the change in words, and marks the card by that change', () => {
  render(<WeekTrend runs={workingRuns(INITIAL_RUNS)} />);
  expect(card('Done first try')).toHaveTextContent(/50% →to 57%7 points better$/);
  expect(card('Done first try')).toHaveAttribute('data-trend', 'better');
  expect(card('Rounds per run')).toHaveTextContent(/1\.5 →to 1\.5 roundsabout the same$/);
  expect(card('Rounds per run')).toHaveAttribute('data-trend', 'same');
  expect(card('Waiting for you')).toHaveTextContent(/2 →to 44 minutes42 minutes worse$/);
  expect(card('Waiting for you')).toHaveAttribute('data-trend', 'worse');
});

it('shows only this week when the week before has no finished run', () => {
  const recent = workingRuns(INITIAL_RUNS).filter((run) => run.updatedMinAgo < 1440);
  render(<WeekTrend runs={recent} />);
  expect(card('Done first try')).toHaveTextContent(/no finished runs the week before$/);
  expect(card('Done first try')).not.toHaveTextContent('→');
});
