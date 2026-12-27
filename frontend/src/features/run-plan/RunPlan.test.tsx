import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import { planArtifact } from '@/domain/planning';
import type { Run } from '@/domain/types';
import { PrototypeStoreProvider } from '@/prototype/store';
import { useRunsStore } from '@/store/runs';
import { RunPlan } from './RunPlan';

function PlanOfRun({ runId, change = (run) => run }: { runId: string; change?: (run: Run) => Run }) {
  const run = useRunsStore().runs.find((item) => item.id === runId);
  if (!run) throw new Error('Missing run ' + runId);
  return <RunPlan run={change(run)} />;
}

function show(runId: string, change?: (run: Run) => Run) {
  render(
    <PrototypeStoreProvider>
      <PlanOfRun runId={runId} change={change} />
    </PrototypeStoreProvider>,
  );
}

const items = (name: string) => within(screen.getByRole('list', { name })).getAllByRole('listitem');

it('shows the current version with when it changed and why', () => {
  show('run-104');
  expect(screen.getByRole('heading', { name: 'Version 3' })).toBeVisible();
  expect(screen.getByText('Current')).toBeVisible();
  expect(within(screen.getByRole('region', { name: 'Plan' })).getByText(/^Changed by the coordinator/)).toBeVisible();
  expect(screen.getByRole('region', { name: 'History' })).toHaveTextContent('this task covers the widget only');
  expect(items('What to do')).toHaveLength(4);
  expect(items('Done when')).toHaveLength(4);
  expect(items('Out of scope').map((item) => item.textContent)).toContain(
    'Replacing hardcoded colors in components other than the widget.',
  );
  expect(screen.getByRole('button', { name: 'Who changes the plan' })).toBeVisible();
});

it('keeps the first version readable from the history', () => {
  show('run-104');
  fireEvent.click(screen.getByRole('button', { name: /^Version 1/ }));
  expect(screen.getByRole('heading', { name: 'Version 1' })).toBeVisible();
  expect(screen.queryByText('Current')).toBeNull();
  expect(items('What to do')).toHaveLength(3);
  expect(items('Out of scope')).toHaveLength(1);
  expect(screen.getByRole('button', { name: /^Version 1/ })).toHaveAttribute('aria-current', 'true');
});

it('compares the shown version with the one before it', () => {
  show('run-104');
  fireEvent.click(screen.getByRole('button', { name: 'Compare versions' }));
  const comparison = screen.getByRole('region', { name: 'Comparison' });
  expect(comparison).toHaveTextContent('v2 to v3: 1 added · 0 removed');
  expect(within(comparison).getByText('- Replacing hardcoded colors in components other than the widget.')).toBeVisible();
  expect(screen.queryByRole('list', { name: 'What to do' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Close comparison' }));
  expect(items('What to do')).toHaveLength(4);
});

it('offers no comparison for a plan that never changed', () => {
  show('run-106');
  expect(screen.getByRole('heading', { name: 'Version 1' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Compare versions' })).toBeNull();
});

it('keeps the planning answers with the plan', () => {
  const answers = [{ question: 'Which layout?\nA) Wide\nB) Compact', answer: 'B) Compact' }];
  show('run-106', (run) => ({ ...run, artifacts: [planArtifact(['Build the compact layout.'], answers)] }));
  const decisions = within(screen.getByRole('region', { name: 'Planning answers' }));
  expect(decisions.getByText('Which layout?')).toBeVisible();
  expect(decisions.getByText('B) Compact')).toBeVisible();
});

it('says in one line that a run has no plan', () => {
  show('run-106', (run) => ({ ...run, artifacts: [] }));
  expect(screen.getByText('No plan for this run.')).toBeVisible();
});
