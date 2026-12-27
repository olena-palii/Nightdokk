import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import type { Run } from '@/domain/types';
import { INITIAL_RUNS } from '@/mocks/mockData';
import { GateRoad } from './GateRoad';

const MINUTES_PER_DAY = 1440;

function returned(daysAgo: number): Run {
  const [run] = INITIAL_RUNS;
  if (!run) throw new Error('No run');
  return { ...run, updatedMinAgo: daysAgo * MINUTES_PER_DAY, loops: [{ from: 'ci', to: 'implement', reason: 'CI failed', atMin: 5 }] };
}

it('counts the returns of the chosen period only', () => {
  const runs = [returned(1), returned(6), returned(20), returned(40)];
  const { rerender } = render(<GateRoad runs={runs} period="week" onPeriodChange={() => {}} />);
  expect(screen.getByText('2 of 2 returns in the last 7 days happened before your review')).toBeInTheDocument();
  rerender(<GateRoad runs={runs} period="month" onPeriodChange={() => {}} />);
  expect(screen.getByText('3 of 3 returns in the last 30 days happened before your review')).toBeInTheDocument();
  rerender(<GateRoad runs={runs} period="day" onPeriodChange={() => {}} />);
  expect(screen.getByText('No returns to Work today')).toBeInTheDocument();
});
