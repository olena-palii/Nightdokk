import { chooseValue } from '@/test/select';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { beforeEach, describe, expect, it } from 'vitest';
import type { ReviewsPart, StatisticsTab } from '@/domain/route';
import { PrototypeStoreProvider } from '@/prototype/store';
import { StatisticsView } from './StatisticsView';

function OpenTab({ first }: { first: StatisticsTab }) {
  const [open, setOpen] = useState<{ tab: StatisticsTab; part: ReviewsPart }>({ tab: first, part: 'findings' });
  return (
    <StatisticsView
      tab={open.tab}
      reviewsPart={open.part}
      onTabChange={(tab, part = 'findings') => setOpen({ tab, part })}
      onOpenRun={() => {}}
    />
  );
}

function renderStatistics(first: StatisticsTab) {
  render(
    <PrototypeStoreProvider>
      <OpenTab first={first} />
    </PrototypeStoreProvider>,
  );
}

const openTab = (name: string) => fireEvent.click(screen.getByRole('tab', { name }));
const blocks = () => screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent);

const setPeriod = (group: string | RegExp, name: string) =>
  fireEvent.click(within(screen.getByRole('group', { name: group })).getByRole('button', { name }));
const ALL_BLOCKS = 'Period of all blocks';

describe('StatisticsView', () => {
  beforeEach(() => localStorage.clear());

  it('keeps the blocks of one question on one tab', () => {
    renderStatistics('overview');
    expect(blocks()).toEqual([
      'Is this week better than the last?',
      'What stands out in your runs?',
      'Is more work getting through first try?',
      'Are problems caught before they reach you?',
      'How long do you wait for CI?',
      'How fast do pull requests get merged?',
    ]);
    openTab('Profiles');
    expect(blocks()).toEqual([
      'Which profile is winning the night shift?',
      'Which agents does the coordinator start?',
      'Cost of one accepted change, by profile',
    ]);
    openTab('Reviews');
    expect(blocks()).toContain("Which profile's reviews are worth it?");
    openTab('Cost');
    expect(blocks()).toContain('Which model reviews cheaper?');
    expect(blocks()).not.toContain("Which profile's reviews are worth it?");
    openTab('Comments');
    expect(blocks()).toEqual(['Number of comments', 'Do the comments get fixed?']);
    openTab('Compare');
    expect(blocks()).toEqual(['Which of two groups of runs does better?']);
  });

  it('opens a pair from the Overview on Compare, and keeps it after a visit to another tab', () => {
    renderStatistics('overview');
    const finding = screen.getByText('Orchestrators are faster and complete more often').closest('li');
    if (!finding) throw new Error('No finding');
    fireEvent.click(within(finding).getByRole('button', { name: 'Compare' }));
    expect(screen.getByRole('tab', { name: 'Compare', selected: true })).toBeVisible();
    expect(screen.getByLabelText('Cohort A run type')).toHaveAttribute('data-value', 'orchestrator');
    expect(screen.getByLabelText('Cohort B run type')).toHaveAttribute('data-value', 'job');
    openTab('Profiles');
    openTab('Compare');
    expect(screen.getByLabelText('Cohort B run type')).toHaveAttribute('data-value', 'job');
  });

  it('switches every block of the Overview to one period, and keeps it after a visit to another tab', () => {
    renderStatistics('overview');
    setPeriod(ALL_BLOCKS, 'Month');
    const showsMonth = () => {
      expect(blocks()[0]).toBe('Is this month better than the last?');
      expect(screen.getByText(/Finished runs per month/)).toBeVisible();
      expect(screen.getByText(/returns in the last 30 days/)).toBeVisible();
      expect(screen.getByText(/^Average per push in the last 30 days/)).toBeVisible();
      expect(within(screen.getByRole('region', { name: 'Median time to merge' })).getAllByRole('listitem')).toHaveLength(6);
    };
    showsMonth();
    openTab('Compare');
    openTab('Overview');
    showsMonth();
  });

  it('changes the period of one block alone, and the switch of all blocks then shows none until it is used', () => {
    renderStatistics('overview');
    const chosen = () =>
      within(screen.getByRole('group', { name: ALL_BLOCKS }))
        .getAllByRole('button')
        .filter((button) => button.getAttribute('aria-pressed') === 'true')
        .map((button) => button.textContent);
    expect(chosen()).toEqual(['Week']);
    setPeriod(/How long do you wait/, 'Day');
    expect(screen.getByText(/^Average per push today/)).toBeVisible();
    expect(screen.getByText(/Finished runs per week/)).toBeVisible();
    expect(chosen()).toEqual([]);
    setPeriod(ALL_BLOCKS, 'Week');
    expect(screen.getByText(/^Average per push in the last 7 days/)).toBeVisible();
    expect(chosen()).toEqual(['Week']);

    chooseValue(screen.getByLabelText('Discovery period'), 'year');
    expect(screen.getByLabelText('Discovery period')).toHaveAttribute('data-value', 'year');
    expect(chosen()).toEqual([]);
  });

  it('lists what stands out in the chosen period', () => {
    renderStatistics('overview');
    setPeriod(ALL_BLOCKS, 'Month');
    expect(screen.getByText(/fewer tokens/i)).toBeVisible();
    expect(screen.getAllByRole('button', { name: 'Compare' }).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText(/^Marked successful:/)).toBeVisible();
    expect(screen.getByText(/^Marked failed:/)).toBeVisible();
    expect(screen.queryByText(/sustained reduction/)).not.toBeInTheDocument();
    expect(screen.queryByText('high confidence')).not.toBeInTheDocument();
  });

  it('compares Cohort A vs Cohort B', () => {
    renderStatistics('compare');

    expect(screen.getByRole('heading', { name: 'Which of two groups of runs does better?' })).toBeVisible();
    chooseValue(screen.getByLabelText('Cohort A provider'), 'all');
    expect(screen.getByText('Completion rate')).toBeVisible();

    chooseValue(screen.getByLabelText('Cohort A model'), 'gpt-sol');
    expect(within(screen.getByLabelText('Cohort A effort')).queryByRole('option', { name: 'Max' })).not.toBeInTheDocument();
    chooseValue(screen.getByLabelText('Cohort A effort'), 'high');
    chooseValue(screen.getByLabelText('Cohort A model'), 'all');
    expect(screen.getByLabelText('Cohort A effort')).toHaveAttribute('data-value', 'high');
  });

  it('scores both cohorts on one radar above the table of averages', () => {
    renderStatistics('compare');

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
    renderStatistics('compare');

    const table = within(screen.getByRole('table', { name: 'Claude against Codex, absolute numbers' }));
    expect(table.getAllByRole('cell', { name: /^Claude: .+ (lower|higher)$/ }).length).toBeGreaterThan(1);
    expect(table.getAllByRole('cell', { name: /^Codex: .+ (lower|higher)$/ }).length).toBeGreaterThan(1);
  });
});
