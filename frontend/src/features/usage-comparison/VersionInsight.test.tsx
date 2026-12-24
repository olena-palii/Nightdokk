import { chooseValue, openList } from '@/test/select';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import type { Usage } from '@/domain/usage';
import { summarizeUsage } from '@/domain/usageMetrics';
import { VersionInsight } from './VersionInsight';

it('keeps ten recorded versions available in a two-version comparison', () => {
  const name = 'design-review';
  const rows: Usage[] = Array.from({ length: 10 }, (_, index) => ({
    name,
    runId: `run-${String(index + 1)}`,
    version: index + 1,
    day: '2026-03-19',
    tokens: (index + 1) * 100,
    events: 3,
    errors: 0,
    reviewRejections: 0,
    issues: [],
  }));
  rows.push({
    name,
    runId: 'extra-run',
    version: 10,
    day: '2026-03-20',
    tokens: 1_000,
    events: 3,
    errors: 0,
    reviewRejections: 0,
    issues: [],
  });
  render(<VersionInsight definition={summarizeUsage(name, rows)} rows={rows} />);

  const baseline = screen.getByRole('combobox', { name: 'Baseline version' });
  const comparison = screen.getByRole('combobox', { name: 'Comparison version' });
  const tokens = within(screen.getByRole('region', { name: 'Tokens per run' }));

  expect(screen.getByText('10 versions with recorded runs')).toBeVisible();
  expect(openList(baseline).getAllByRole('option')).toHaveLength(10);
  fireEvent.keyDown(baseline, { key: 'Escape' });
  expect(openList(comparison).getAllByRole('option')).toHaveLength(10);
  fireEvent.keyDown(comparison, { key: 'Escape' });
  expect(baseline).toHaveAttribute('data-value', '9');
  expect(comparison).toHaveAttribute('data-value', '10');
  expect(comparison).toHaveAccessibleDescription(/^2 runs/);
  expect(tokens.getByText('1,000')).toBeVisible();

  chooseValue(baseline, '1');
  expect(tokens.getByText('100')).toBeVisible();
  expect(tokens.getByText('+900')).toBeVisible();
  expect(tokens.getByText('worse')).toBeVisible();
  expect(within(screen.getByRole('region', { name: 'Errors per run' })).queryByText(/better|worse/)).not.toBeInTheDocument();
  expect(tokens.queryByText('v9')).not.toBeInTheDocument();

  chooseValue(comparison, '1');
  expect(baseline).toHaveAttribute('data-value', '10');
  expect(comparison).toHaveAttribute('data-value', '1');
  expect(tokens.getByText('-900')).toBeVisible();
  expect(tokens.getByText('better')).toBeVisible();
});

it('calls a change neither better nor worse when both versions show the same rounded value', () => {
  const name = 'design-review';
  const row = { name, day: '2026-03-19', tokens: 100, events: 3, reviewRejections: 0, issues: [] };
  const rows: Usage[] = [
    ...Array.from({ length: 50 }, (_, index) => ({ ...row, runId: `old-${String(index)}`, version: 1, errors: index < 8 ? 1 : 0 })),
    ...Array.from({ length: 50 }, (_, index) => ({ ...row, runId: `new-${String(index)}`, version: 2, errors: index < 12 ? 1 : 0 })),
  ];
  render(<VersionInsight definition={summarizeUsage(name, rows)} rows={rows} />);
  const errors = within(screen.getByRole('region', { name: 'Errors per run' }));
  expect(errors.getAllByText('0.2')).toHaveLength(2);
  expect(errors.queryByText(/better|worse/)).not.toBeInTheDocument();
});
