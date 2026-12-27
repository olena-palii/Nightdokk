import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import type { Run } from '@/domain/types';
import { INITIAL_RUNS } from '@/mocks/mockData';
import { RunPath } from './RunPath';

const MINUTES_PER_DAY = 1440;

function finished(daysAgo: number, state: 'completed' | 'failed'): Run {
  const [run] = INITIAL_RUNS;
  if (!run) throw new Error('No run');
  const status: Run['status'] = state === 'completed' ? { state } : { ...run.status, state: 'failed' };
  return { ...run, updatedMinAgo: daysAgo * MINUTES_PER_DAY, loops: [], status };
}

it('draws a bar per day, week or month and compares the first-try share of the latest bar with the one before', () => {
  const runs = [finished(0, 'completed'), finished(1, 'failed'), finished(8, 'completed')];
  const { rerender } = render(<RunPath runs={runs} period="week" onPeriodChange={() => {}} />);
  expect(screen.getByText('First-try share went down from 100% to 50% this week. Finished runs per week.')).toBeInTheDocument();
  expect(screen.getByLabelText('Dec 13: 1 first try, 0 sent back, then done, 1 failed')).toBeInTheDocument();

  rerender(<RunPath runs={runs} period="day" onPeriodChange={() => {}} />);
  expect(screen.getByText('First-try share went up from 0% to 100% today. Finished runs per day.')).toBeInTheDocument();
  rerender(<RunPath runs={runs} period="month" onPeriodChange={() => {}} />);
  expect(screen.getByText('Too few finished runs to see a direction. Finished runs per month.')).toBeInTheDocument();
});
