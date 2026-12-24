import { chooseValue } from '@/test/select';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PrototypeStoreProvider } from '@/prototype/store';
import { CompareDiscoverView } from './CompareDiscoverView';

describe('CompareDiscoverView', () => {
  it('lists what stands out on opening and compares Cohort A vs Cohort B', () => {
    render(
      <PrototypeStoreProvider>
        <CompareDiscoverView />
      </PrototypeStoreProvider>,
    );

    expect(screen.getByRole('heading', { name: 'Which of two groups of runs does better?' })).toBeVisible();
    expect(screen.getByText(/fewer tokens/i)).toBeVisible();
    expect(screen.getAllByRole('button', { name: 'Compare below' }).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText(/^Marked successful:/)).toBeVisible();
    expect(screen.queryByText(/sustained reduction/)).not.toBeInTheDocument();
    expect(screen.queryByText('high confidence')).not.toBeInTheDocument();

    chooseValue(screen.getByLabelText('Discovery period'), '7d');
    expect(screen.getByLabelText('Discovery period')).toHaveAttribute('data-value', '7d');

    chooseValue(screen.getByLabelText('Cohort A provider'), 'all');
    expect(screen.getByText('Completion rate')).toBeVisible();

    chooseValue(screen.getByLabelText('Cohort A model'), 'gpt-6.2-sol');
    expect(within(screen.getByLabelText('Cohort A effort')).queryByRole('option', { name: 'Max' })).not.toBeInTheDocument();
    chooseValue(screen.getByLabelText('Cohort A effort'), 'high');
    chooseValue(screen.getByLabelText('Cohort A model'), 'all');
    expect(screen.getByLabelText('Cohort A effort')).toHaveAttribute('data-value', 'high');
  });

  it('scores both cohorts on one radar above the table of averages', () => {
    render(
      <PrototypeStoreProvider>
        <CompareDiscoverView />
      </PrototypeStoreProvider>,
    );

    const scores = within(screen.getByRole('region', { name: 'Claude against Codex' }));
    expect(scores.getByRole('heading', { name: /^Claude \d+ against Codex \d+/ })).toBeVisible();
    expect(scores.getByRole('img', { name: 'Claude and Codex on one radar; Codex is dashed' })).toBeVisible();
    expect(scores.getByRole('rowheader', { name: 'Passed Checks on the first round' })).toBeVisible();
    expect(screen.getByText('Avg duration')).toBeVisible();

    chooseValue(screen.getByLabelText('Cohort A provider'), 'antigravity');
    expect(screen.queryByRole('region', { name: 'Claude against Codex' })).not.toBeInTheDocument();
    expect(screen.getByText('Each cohort needs 3 finished runs to get a score.')).toBeVisible();
    expect(screen.getByText('Avg duration')).toBeVisible();
  });

  it('shows rows where Claude is better and rows where Codex is better', () => {
    render(
      <PrototypeStoreProvider>
        <CompareDiscoverView />
      </PrototypeStoreProvider>,
    );

    const table = within(screen.getByRole('table', { name: 'Claude against Codex, absolute numbers' }));
    expect(table.getAllByRole('cell', { name: /^Claude: .+ (lower|higher)$/ }).length).toBeGreaterThan(1);
    expect(table.getAllByRole('cell', { name: /^Codex: .+ (lower|higher)$/ }).length).toBeGreaterThan(1);
  });
});
