import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import { efficiencyMetrics } from '@/domain/efficiency';
import { COMPARISON_AXES } from '@/domain/groupComparison';
import { derivedJournal } from '@/domain/runDecisions';
import { pipelineTrack, returnReason } from '@/domain/stages';
import { runAverages } from '@/domain/usage';
import { ManagerSettingsTab } from '@/features/manager-settings/ManagerSettingsTab';
import { RunHeadBar } from '@/features/run-head/RunHead';
import { useBoardsStore } from '@/store/boards';
import { useManagersStore } from '@/store/managers';
import { useRunsStore } from '@/store/runs';
import { withPrDecision } from './runConversation';
import { PrototypeStoreProvider } from './store';

const useStores = () => ({ ...useManagersStore(), ...useRunsStore(), ...useBoardsStore() });

function renderManager(runId: string) {
  const current: { stores?: ReturnType<typeof useStores> } = {};
  function Probe() {
    const stores = useStores();
    current.stores = stores;
    const manager = stores.managers.find(({ id }) => id === 'statement-import');
    const run = stores.runs.find(({ id }) => id === runId);
    return (
      <>
        {manager ? <ManagerSettingsTab manager={manager} /> : null}
        {run ? <RunHeadBar run={run} actions={null} /> : null}
      </>
    );
  }
  render(<Probe />, { wrapper: PrototypeStoreProvider });
  const stores = () => current.stores as ReturnType<typeof useStores>;
  const runNamed = (id: string) => {
    const run = stores().runs.find((item) => item.id === id);
    if (!run) throw new Error(`No run ${id}`);
    return run;
  };
  const ticketOf = (id: string) => stores().tickets.find(({ work }) => work.kind === 'agent' && work.runId === id);
  return { stores, runNamed, ticketOf };
}

const choose = (position: string) => fireEvent.click(screen.getByRole('button', { name: position }));
const note = (name: string) => screen.queryByRole('note', { name });
const lastStage = (run: Parameters<typeof pipelineTrack>[0]) => pipelineTrack(run).at(-1)?.label;

it('keeps a run for the owner, leaves it with a reason, or approves it, as the position says', () => {
  const { runNamed, ticketOf } = renderManager('run-103');
  const setting = within(screen.getByRole('group', { name: 'Who approves finished work' }));
  expect(setting.getByRole('button', { name: 'Auto' })).toHaveAttribute('aria-pressed', 'true');
  expect(note('Left to you by the manager')).toHaveTextContent(
    'Statement import leaves this to you: the change affects how amounts of money are read from a file.',
  );

  choose('Always you');
  expect(note('Left to you by the manager')).not.toBeInTheDocument();
  expect(runNamed('run-103').pr?.review).toBe('awaiting_you');
  expect(screen.getByText('Every finished run waits for you.')).toBeVisible();

  choose('Auto');
  expect(note('Left to you by the manager')).toBeVisible();

  choose('Always the manager');
  expect(runNamed('run-103').pr).toMatchObject({ state: 'merged', review: 'approved' });
  expect(note('Approved by the manager')).toHaveTextContent(
    /^Statement import approved this on 13 Dec, \d\d:\d\d: every check passed and every criterion is met\.$/,
  );
  expect(lastStage(runNamed('run-103'))).toBe('Manager');
  expect(ticketOf('run-103')?.history?.at(-1)).toMatchObject({ to: 'done', by: 'Manager', reason: 'Merged' });

  choose('Always you');
  expect(runNamed('run-103').pr?.state).toBe('merged');
});

it('sends a run with a conflict back instead of approving it, and keeps runs without a manager for the owner', () => {
  const { runNamed } = renderManager('run-115');
  choose('Always the manager');
  const sent = runNamed('run-115');
  expect(sent.status.state).toBe('running');
  expect(sent.pr?.state).toBe('open');
  expect(returnReason(sent.loops.at(-1) as NonNullable<ReturnType<typeof sent.loops.at>>)).toBe(
    'Manager: Resolve the conflict with the main branch',
  );
  expect(runNamed('run-116').pr).toMatchObject({ state: 'open', review: 'awaiting_you' });
  expect(derivedJournal(sent).map(({ what }) => what)).toContain('The manager sent the work back from Review to Implement');
  const without = { ...sent, loops: sent.loops.slice(0, -1) };
  expect(runAverages([sent]).avgOwnerReturns).toBe(runAverages([without]).avgOwnerReturns);
  expect(efficiencyMetrics([sent]).returns).toEqual(efficiencyMetrics([without]).returns);
  const finished = { ...sent, status: { state: 'completed' as const }, loops: sent.loops.slice(-1) };
  expect(COMPARISON_AXES.owner.good(finished)).toBe(true);
});

it('says whose changes a sent-back run works on', () => {
  const { stores } = renderManager('run-103');
  const waiting = stores().runs.find(({ id }) => id === 'run-103');
  if (!waiting?.pr) throw new Error('run-103 has no pull request');
  const commented = { ...waiting, pr: { ...waiting.pr, unresolvedComments: 1 } };
  const decision = { kind: 'changes_requested', comment: 'Answer' } as const;
  expect(withPrDecision(commented, decision, 'byManager').now).toBe('Working on the manager’s requested changes');
  expect(withPrDecision(commented, decision).now).toBe('Working on your requested changes');
});

it('records an approval of the owner as theirs', () => {
  const { stores, runNamed, ticketOf } = renderManager('run-103');
  act(() => stores().decidePr('run-103', { kind: 'approved' }));
  expect(runNamed('run-103').verdict).toBeUndefined();
  expect(lastStage(runNamed('run-103'))).toBe('You');
  expect(ticketOf('run-103')?.history?.at(-1)).toMatchObject({ to: 'done', by: 'You' });
});

it('gives a new manager Auto', () => {
  const { stores } = renderManager('run-103');
  let id = '';
  act(() => {
    id = stores().addManager({ name: 'Second', goal: '', projectId: 'nightdokk', boardId: 'brd-3' });
  });
  expect(stores().managers.find((manager) => manager.id === id)?.approver).toBe('auto');
});
