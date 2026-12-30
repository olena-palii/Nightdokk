import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { workingRuns } from '@/domain/runCounts';
import { INITIAL_RUNS } from '@/mocks/mockData';
import { PeriodTrend } from './PeriodTrend';

const card = (question: string) => {
  const found = screen.getByText(question).closest<HTMLElement>('[data-trend]');
  if (!found) throw new Error(`No card ${question}`);
  return found;
};

it('shows last week, this week and the change in words, and marks the card by that change', () => {
  render(<PeriodTrend runs={workingRuns(INITIAL_RUNS)} period="week" onPeriodChange={() => {}} />);
  expect(screen.getByText('22 finished runs in the last 7 days, 8 finished runs in the 7 days before')).toBeInTheDocument();
  expect(card('Done first try')).toHaveTextContent(/50% →to 55%5 points better$/);
  expect(card('Done first try')).toHaveAttribute('data-trend', 'better');
  expect(card('Rounds per run')).toHaveTextContent(/1\.5 →to 1\.5 roundsabout the same$/);
  expect(card('Rounds per run')).toHaveAttribute('data-trend', 'same');
  expect(card('Waiting for you')).toHaveTextContent(/2 →to 66 minutes64 minutes worse$/);
  expect(card('Waiting for you')).toHaveAttribute('data-trend', 'worse');
});

it('shows only this week when the week before has no finished run', () => {
  const recent = workingRuns(INITIAL_RUNS).filter((run) => run.updatedMinAgo < 1440);
  render(<PeriodTrend runs={recent} period="week" onPeriodChange={() => {}} />);
  expect(card('Done first try')).toHaveTextContent(/no finished runs before that$/);
  expect(card('Done first try')).not.toHaveTextContent('→');
});
