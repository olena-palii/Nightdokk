import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PrototypeStoreProvider } from '@/prototype/store';
import { AgentsView } from './AgentsView';

function show(tab: 'requests' | 'ready') {
  render(
    <PrototypeStoreProvider>
      <AgentsView
        tab={tab}
        selectedRunId={null}
        detailTab="overview"
        onTabChange={() => {}}
        onSelectRun={() => {}}
        onDetailTabChange={() => {}}
        onOpenFullPage={() => {}}
      />
    </PrototypeStoreProvider>,
  );
}

const row = (runId: string) => within(screen.getByRole('row', { name: (name) => name.includes(runId) }));

describe('owner move in the run table', () => {
  it('names what a waiting run needs from you under its status', () => {
    show('requests');
    expect(row('run-118').getByRole('button', { name: /Budget limit/ })).toBeVisible();
  });

  it('names what a run ready for review needs from you', () => {
    show('ready');
    expect(row('run-103').getByRole('button', { name: /Decide/ })).toBeVisible();
  });
});
