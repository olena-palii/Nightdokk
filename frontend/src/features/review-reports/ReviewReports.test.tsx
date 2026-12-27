import { render, screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import { PrototypeStoreProvider } from '@/prototype/store';
import { ReviewReports } from './ReviewReports';

it('answers whose reviews log useful issues, what each profile catches, and whether size matters, with empty cells left blank', () => {
  render(
    <PrototypeStoreProvider>
      <ReviewReports />
    </PrototypeStoreProvider>,
  );
  expect(screen.getByText('Share of the decided issues that you fixed.')).toBeVisible();
  const heat = screen.getByRole('table', { name: 'Issues by profile and tag' });
  expect(
    within(heat)
      .getAllByRole('rowheader')
      .map((row) => row.textContent),
  ).toEqual(expect.arrayContaining(['Standard', 'Low cost', 'Double review', 'Total']));
  expect(within(heat).getAllByRole('columnheader')).toHaveLength(12);
  expect(screen.getByText('The 10 most frequent of 12 issue tags.')).toBeVisible();
  const cells = within(heat).getAllByRole('cell');
  expect(cells.some((cell) => cell.textContent === '')).toBe(true);
  expect(cells.some((cell) => cell.textContent === '0')).toBe(false);
  expect(screen.getByRole('img', { name: /Lines added and removed/ })).toBeVisible();
});
