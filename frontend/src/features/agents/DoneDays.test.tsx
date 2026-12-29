import { useState } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { AgentTab } from '@/domain/route';
import { PrototypeStoreProvider } from '@/prototype/store';
import { AgentsView } from './AgentsView';

function Harness() {
  const [tab, setTab] = useState<AgentTab>('ready');
  const [selected, setSelected] = useState<string | null>(null);
  return (
    <AgentsView
      onOpenSetup={() => {}}
      tab={tab}
      selectedRunId={selected}
      detailTab="overview"
      onTabChange={setTab}
      onSelectRun={setSelected}
      onDetailTabChange={() => {}}
      onOpenFullPage={() => {}}
    />
  );
}

const show = () =>
  render(
    <PrototypeStoreProvider>
      <Harness />
    </PrototypeStoreProvider>,
  );

const goTo = (name: RegExp) =>
  fireEvent.click(within(screen.getByRole('tablist', { name: 'Agents view sections' })).getByRole('tab', { name }));

const days = () => screen.queryAllByRole('rowheader').map((header) => header.textContent);

describe('the days of finished runs', () => {
  it.each([/^Requests/, /^Ready/, /^Running/])('are not shown on the %s tab', (tab) => {
    show();
    goTo(tab);
    expect(days()).toEqual([]);
  });

  it('head the Done tab, newest first', () => {
    show();
    goTo(/^Done/);
    expect(days().slice(0, 2)).toEqual([expect.stringMatching(/^Today/), expect.stringMatching(/^Yesterday/)]);
  });

  it('put a run you have just merged first under today', () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Add CSV import validation for multi-currency statements' }));
    fireEvent.click(screen.getByRole('button', { name: 'Approve & merge' }));
    goTo(/^Done/);
    const [, today, first] = screen.getAllByRole('row');
    expect(today).toHaveTextContent(/^Today/);
    expect(first).toHaveTextContent('run-103');
  });
});
