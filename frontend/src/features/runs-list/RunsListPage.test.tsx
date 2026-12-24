import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ListedRun } from '@/domain/orchestratorRuns';
import { provideOrchestratorRuns } from '@/store/orchestratorRuns';
import { RunsListPage } from './RunsListPage';

function run(id: string, overrides: Partial<ListedRun> = {}): ListedRun {
  return {
    id,
    title: id,
    state: 'running',
    reason: null,
    stage: 'work',
    current_step_id: null,
    usage: { input_tokens: 0, output_tokens: 0 },
    created_at: '2026-01-01T10:00:00Z',
    started_at: null,
    finished_at: null,
    updated_at: '2026-01-01T10:00:00Z',
    ...overrides,
  };
}

const query = { filter: 'all', sort: 'needs-you' } as const;

function page(runs: readonly ListedRun[], connection: 'live' | 'offline' = 'live') {
  return provideOrchestratorRuns({ connection, runs, start: () => Promise.resolve() })(
    <RunsListPage query={query} onQueryChange={() => undefined} />,
  );
}

function isAbove(first: string, second: string): boolean {
  const position = screen.getByText(first).compareDocumentPosition(screen.getByText(second));
  return (position & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
}

describe('RunsListPage', () => {
  it('lists the run that needs you first, with why', () => {
    render(page([run('quiet'), run('asks', { state: 'waiting_input' })]));
    expect(isAbove('asks', 'quiet')).toBe(true);
    expect(screen.getByText('Waiting for your approval')).toBeInTheDocument();
  });

  it('says there is no live connection and shows no run as running', () => {
    render(page([run('busy')], 'offline'));
    expect(screen.getByRole('status')).toHaveTextContent('No live connection');
    expect(screen.queryByText('Working')).not.toBeInTheDocument();
  });

  it('keeps rows in place while the pointer is over the list', () => {
    const before = [run('a', { updated_at: '2026-01-02T10:00:00Z' }), run('b')];
    const { rerender } = render(page(before));
    fireEvent.mouseEnter(screen.getByRole('table'));
    rerender(page([run('a'), run('b', { state: 'waiting_input' })]));
    expect(isAbove('a', 'b')).toBe(true);
    fireEvent.mouseLeave(screen.getByRole('table'));
    expect(isAbove('b', 'a')).toBe(true);
  });

  it('shows all runs after a run was started', async () => {
    const onQueryChange = vi.fn();
    render(
      provideOrchestratorRuns({ connection: 'live', runs: [], start: () => Promise.resolve() })(
        <RunsListPage query={{ filter: 'finished', sort: 'newest' }} onQueryChange={onQueryChange} />,
      ),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Start a run' }));
    fireEvent.change(screen.getByLabelText('Task'), { target: { value: 'Fix it' } });
    fireEvent.click(screen.getByRole('button', { name: 'Start run' }));
    await act(async () => {});
    expect(onQueryChange).toHaveBeenCalledWith({ filter: 'all', sort: 'newest' });
  });
});
