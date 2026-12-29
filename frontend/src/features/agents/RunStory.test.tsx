import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PrototypeStoreProvider } from '@/prototype/store';
import { AgentsView } from './AgentsView';

function overview(runId: string) {
  render(
    <PrototypeStoreProvider>
      <AgentsView
        onOpenSetup={() => {}}
        tab="orchestrators"
        selectedRunId={runId}
        detailTab="overview"
        onTabChange={() => {}}
        onSelectRun={() => {}}
        onDetailTabChange={() => {}}
        onOpenFullPage={() => {}}
      />
    </PrototypeStoreProvider>,
  );
  return within(screen.getByRole('tabpanel', { name: 'Run details' }));
}

const follows = (before: Element, after: Element) => Boolean(before.compareDocumentPosition(after) & Node.DOCUMENT_POSITION_FOLLOWING);

describe('the run story in Overview', () => {
  it('comes after the facts and review gate, and before the attached artifacts', () => {
    const panel = overview('run-114');
    const story = panel.getByRole('region', { name: 'Run story' });
    const before = [panel.getByRole('textbox', { name: 'Add tag' }), panel.getByRole('region', { name: 'Review gate' })];
    expect(before.map((element) => follows(element, story))).toEqual([true, true]);
    expect(follows(story, panel.getByRole('region', { name: 'Artifacts' }))).toBe(true);
  });

  it('tells the run from the request to now, naming the gate that sent work back', () => {
    const steps = within(overview('run-114').getByRole('region', { name: 'Run story' })).getAllByRole('listitem');
    expect(steps[0]).toHaveTextContent('You asked');
    expect(steps.at(-1)).toHaveTextContent('now');
    expect(steps.some((step) => step.textContent.includes('Checks sent the work back'))).toBe(true);
  });
});
