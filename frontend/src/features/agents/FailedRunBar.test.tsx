import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { DetailTab } from '@/domain/detailTabs';
import { INITIAL_RUNS } from '@/mocks/mockData';
import { PAST_RUNS } from '@/mocks/pastRuns';
import { PrototypeStoreProvider } from '@/prototype/store';
import { AgentsView } from './AgentsView';

function failedRun(detailTab: DetailTab, onDetailTabChange = vi.fn()) {
  render(
    <PrototypeStoreProvider>
      <AgentsView
        onOpenSetup={() => {}}
        tab="requests"
        selectedRunId="run-108"
        detailTab={detailTab}
        onTabChange={() => {}}
        onSelectRun={() => {}}
        onDetailTabChange={onDetailTabChange}
        onOpenFullPage={() => {}}
      />
    </PrototypeStoreProvider>,
  );
  return { note: within(screen.getByRole('region', { name: 'Run note' })), onDetailTabChange };
}

describe('the bar under a failed run', () => {
  it('offers the stream, where the failure is', () => {
    const { note, onDetailTabChange } = failedRun('overview');
    fireEvent.click(note.getByRole('button', { name: 'Open stream' }));
    expect(onDetailTabChange).toHaveBeenCalledWith('stream');
  });

  it('leads to a stream that has the failure in it', () => {
    const failed = [...INITIAL_RUNS, ...PAST_RUNS].filter((run) => run.status.state === 'failed');
    expect(failed.filter((run) => run.stream.length === 0).map((run) => run.id)).toEqual([]);
  });

  it('offers nothing on the stream itself', () => {
    const { note } = failedRun('stream');
    expect(note.queryByRole('button')).toBeNull();
  });

  it('leaves the rounds to the run story', () => {
    failedRun('overview');
    expect(screen.queryByRole('list', { name: 'Rounds' })).toBeNull();
  });
});
