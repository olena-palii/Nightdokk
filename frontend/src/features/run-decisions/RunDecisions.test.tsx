import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { INITIAL_RUNS } from '@/mocks/mockData';
import { PrototypeStoreProvider } from '@/prototype/store';
import { RunDecisions } from './RunDecisions';

function journal(runId: string) {
  const run = INITIAL_RUNS.find((item) => item.id === runId);
  if (!run) throw new Error(`No seed run ${runId}`);
  const onOpen = vi.fn();
  render(
    <PrototypeStoreProvider>
      <RunDecisions run={run} onOpen={onOpen} />
    </PrototypeStoreProvider>,
  );
  return { onOpen, entries: () => within(screen.getByRole('list', { name: 'Coordinator journal' })).getAllByRole('listitem') };
}

describe('the Decisions tab of a run', () => {
  it('lists decisions and blockers only, newest first, each decision with its reason', () => {
    const { entries } = journal('run-104');
    const rows = entries();
    expect(rows).toHaveLength(6);
    expect(rows[0]).toHaveTextContent('Blocker');
    expect(rows[0]).toHaveTextContent('Asked where the component gallery should open');
    expect(rows[0]).toHaveTextContent('Waiting for your answer.');
    const decisions = rows.filter((row) => within(row).queryByText('Decision'));
    expect(decisions).toHaveLength(4);
    for (const row of decisions) expect(within(row).getByText('Why')).toBeInTheDocument();
    expect(screen.queryByText('Handed palette and typography to Implement')).not.toBeInTheDocument();
  });

  it('shows the ordinary steps too once Show actions is on, with who did each', () => {
    const { entries } = journal('run-104');
    fireEvent.click(screen.getByRole('switch', { name: 'Show actions' }));
    expect(entries()).toHaveLength(11);
    const step = screen.getByText('Finished palette and typography').closest('li');
    expect(step).toHaveTextContent('Sunny · Implement');
    expect(step).not.toHaveTextContent('Why');
  });

  it('says how many decisions, blockers and actions the run has', () => {
    journal('run-104');
    expect(screen.getByRole('status')).toHaveTextContent('4 decisions · 2 blockers · 5 actions');
  });

  it('opens the tab an entry concerns', () => {
    const { onOpen, entries } = journal('run-104');
    const question = entries().find((row) => row.textContent.includes('Asked where the component gallery should open'));
    if (!question) throw new Error('The open question is not listed');
    fireEvent.click(within(question).getByRole('button', { name: 'Question in Chat' }));
    fireEvent.click(screen.getByRole('button', { name: 'Issue ND-36' }));
    fireEvent.click(screen.getByRole('button', { name: 'Plan' }));
    expect(onOpen.mock.calls).toEqual([['chat'], ['issues'], ['plan']]);
  });

  it('says so when the run has nothing recorded, and has no actions to show', () => {
    journal('term-91c2');
    expect(screen.getByText('Nothing recorded yet.')).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Show actions' })).toBeDisabled();
  });

  it('lists what a run with no written journal waits for', () => {
    const { entries } = journal('run-118');
    expect(entries()).toHaveLength(1);
    expect(entries()[0]).toHaveTextContent('Stopped at the budget of $5.00 while checking the grouped list');
  });
});
