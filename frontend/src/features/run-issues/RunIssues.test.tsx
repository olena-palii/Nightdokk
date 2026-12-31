import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { LoopLinksProvider } from '@/features/loop-links/loopLinks';
import { PrototypeStoreProvider } from '@/prototype/store';
import { useRunsStore } from '@/store/runs';
import { RunIssues } from './RunIssues';

function IssuesOfRun({ runId }: { runId: string }) {
  const { runs } = useRunsStore();
  const run = runs.find((item) => item.id === runId);
  if (!run) throw new Error('Missing run ' + runId);
  return <RunIssues run={run} />;
}

it('opens Prevention for the tag pressed on an issue of the run', () => {
  const openTag = vi.fn();
  const idle = () => undefined;
  const links = {
    openTag,
    openExperiment: idle,
    openIssue: idle,
    openRun: idle,
  };
  render(
    <PrototypeStoreProvider>
      <LoopLinksProvider value={links}>
        <IssuesOfRun runId="session-41" />
      </LoopLinksProvider>
    </PrototypeStoreProvider>,
  );

  fireEvent.click(screen.getByRole('button', { name: 'agent-loop' }));

  expect(openTag).toHaveBeenCalledWith('agent-loop');
});

it('shows where an issue of the run arose', () => {
  render(
    <PrototypeStoreProvider>
      <IssuesOfRun runId="run-111" />
    </PrototypeStoreProvider>,
  );

  expect(screen.getAllByText('Agent review · Design review · v3')).toHaveLength(2);
});

it('shows the decision on an issue and its reason', () => {
  render(
    <PrototypeStoreProvider>
      <IssuesOfRun runId="run-111" />
    </PrototypeStoreProvider>,
  );

  expect(screen.getByText('The measured contrast is 4.8 to 1, above the 4.5 minimum.')).toBeInTheDocument();
  expect(screen.getAllByText('Not a problem.').length).toBeGreaterThan(0);
});
