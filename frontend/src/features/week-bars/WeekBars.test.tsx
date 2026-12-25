import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { WeekBars } from './WeekBars';

it('names each start day, also when that day has no issues', () => {
  render(<WeekBars label="flaky-test" tags={['flaky-test']} issues={[]} appliedDates={['2026-12-10', '2026-12-08', '2026-12-10']} />);
  expect(screen.getByRole('img')).toHaveAccessibleName(
    'flaky-test: issues per days (last 8d), oldest first: 0, 0, 0, 0, 0, 0, 0, 0; started 2026-12-08, 2026-12-10',
  );
});

it('names no start day when no experiment was started', () => {
  render(<WeekBars label="flaky-test" tags={['flaky-test']} issues={[]} appliedDates={[]} />);
  expect(screen.getByRole('img')).toHaveAccessibleName('flaky-test: issues per weeks (last 8w), oldest first: 0, 0, 0, 0, 0, 0, 0, 0');
});
