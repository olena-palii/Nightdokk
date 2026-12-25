import { useEffect } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PrototypeStoreProvider } from '@/prototype/store';
import { HistoryPage } from './ProjectHistory';
import { useProjectsStore } from '@/store/projects';

function ScopedHistory({ projectId, onOpenRun }: { projectId: string; onOpenRun: (runId: string) => void }) {
  const { selectOnlyProject } = useProjectsStore();
  useEffect(() => selectOnlyProject(projectId), [projectId, selectOnlyProject]);
  return <HistoryPage onOpenRun={onOpenRun} />;
}

function renderHistory(projectId: string) {
  const onOpenRun = vi.fn();
  render(
    <PrototypeStoreProvider>
      <ScopedHistory projectId={projectId} onOpenRun={onOpenRun} />
    </PrototypeStoreProvider>,
  );
  return { onOpenRun };
}

describe('HistoryPage', () => {
  it("shows the selected project's merged pull requests on the Insights tab", () => {
    renderHistory('orbit-audio');
    fireEvent.click(screen.getByRole('tab', { name: 'Insights' }));
    expect(screen.getByRole('region', { name: 'Pull request throughput' })).toBeInTheDocument();
    expect(screen.getByText(/^47 merged/)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 2, name: /2026$/ })).not.toBeInTheDocument();
  });

  it("shows only the selected project's days, newest first, each with its tokens", () => {
    renderHistory('orbit-audio');
    expect(screen.getAllByRole('heading', { level: 2, name: /2026$/ }).map((day) => day.textContent)).toEqual([
      'Sunday 13 December 2026',
      'Saturday 12 December 2026',
      'Thursday 10 December 2026',
      'Wednesday 9 December 2026',
      'Tuesday 8 December 2026',
      'Thursday 3 December 2026',
      'Tuesday 24 November 2026',
    ]);

    const today = within(screen.getByRole('region', { name: 'Sunday 13 December 2026' }));
    expect(today.getByText('153k tokens')).toBeInTheDocument();
    expect(today.getByText('Debounce rapid notification bursts')).toBeInTheDocument();
    expect(today.getByText('Failed')).toBeInTheDocument();
    expect(today.getAllByText('coder · codex')).toHaveLength(2);
    expect(screen.queryByText('Show account names in the transfer list')).not.toBeInTheDocument();
  });

  it('splits the tokens of an entry only when several agents worked on it', () => {
    renderHistory('orbit-audio');
    const day = within(screen.getByRole('region', { name: 'Saturday 12 December 2026' }));
    const entry = within(day.getByText('Load chimes before the first notification').closest('li') ?? document.body);
    expect(entry.getByRole('link', { name: 'coder · antigravity' }).parentElement).toHaveTextContent('84k');
    expect(entry.getByRole('link', { name: 'reviewer · claude' }).parentElement).toHaveTextContent('26k');
    const today = within(screen.getByRole('region', { name: 'Sunday 13 December 2026' }));
    const alone = within(today.getByText('Debounce rapid notification bursts').closest('li') ?? document.body);
    expect(alone.getByRole('link', { name: 'coder · codex' }).parentElement).toHaveTextContent(/^coder · codex$/);
  });

  it('sums up tokens, runs, days, and the share of each agent without dollars', () => {
    renderHistory('orbit-audio');
    const totals = within(screen.getByRole('region', { name: 'Project totals' }));
    expect(totals.getByText('578k tokens')).toBeInTheDocument();
    expect(totals.getByText('9 runs · 7 active days')).toBeInTheDocument();
    expect(totals.getByText('153k · 26%')).toBeInTheDocument();
    expect(totals.getByRole('link', { name: 'coder · codex' })).toHaveAttribute('href', '#/library/coder');
    expect(totals.getByRole('meter', { name: 'coder · codex share of tokens' })).toHaveAttribute('aria-valuenow', '26');
    expect(screen.queryByText(/\$/)).not.toBeInTheDocument();
  });

  it('opens runs that still exist and shows older ones as plain text', () => {
    const { onOpenRun } = renderHistory('orbit-audio');
    fireEvent.click(screen.getByRole('button', { name: 'Open run-108' }));
    expect(onOpenRun).toHaveBeenCalledExactlyOnceWith('run-108');

    expect(screen.getByText('run-098')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open run-098' })).not.toBeInTheDocument();
  });

  it('says when selected projects have no history', () => {
    renderHistory('mobile-client');
    expect(screen.getByText(/^No history yet/)).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Project totals' })).not.toBeInTheDocument();
  });
});
