import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { INITIAL_RUNS } from '@/mocks/mockData';
import { PrototypeStoreProvider } from '@/prototype/store';
import type { Run } from '@/domain/types';
import { DemoEventsPanel } from './DemoEventsPanel';
import { useProjectsStore } from '@/store/projects';
import { useAttention } from '@/store/attention';

function AttentionCounts() {
  const { selectOnlyProject } = useProjectsStore();
  const { requests, ready } = useAttention();
  return (
    <>
      <output aria-label="Requests">{requests.length}</output>
      <output aria-label="Ready">{ready.length}</output>
      <button type="button" onClick={() => selectOnlyProject('orbit-audio')}>
        Only Orbit
      </button>
    </>
  );
}

function renderPanel(initialRuns?: Run[]) {
  render(
    <PrototypeStoreProvider initialRuns={initialRuns}>
      <DemoEventsPanel />
      <AttentionCounts />
    </PrototypeStoreProvider>,
  );
}

const count = (name: string) => Number(screen.getByRole('status', { name }).textContent);
const button = (name: string) => screen.getByRole('button', { name });

describe('DemoEventsPanel', () => {
  it('is marked as prototype only', () => {
    renderPanel();
    expect(screen.getByText('Prototype only')).toBeInTheDocument();
  });

  it('adds a request and says which run asked', () => {
    renderPanel();
    const before = count('Requests');
    fireEvent.click(button('Agent asks a question'));
    expect(count('Requests')).toBe(before + 1);
    expect(screen.getByText('run-102 asked a question. Find it in Requests.')).toBeInTheDocument();
  });

  it('makes a run ready for review', () => {
    renderPanel();
    const before = count('Ready');
    fireEvent.click(button('Run becomes ready'));
    expect(count('Ready')).toBe(before + 1);
    expect(screen.getByText('run-102 is ready for review. Find it in Ready.')).toBeInTheDocument();
  });

  it('says when the project filter hides the changed run', () => {
    renderPanel();
    fireEvent.click(button('Only Orbit'));
    fireEvent.click(button('Agent asks a question'));
    expect(screen.getByText(/The project filter hides it now/)).toBeInTheDocument();
  });

  it('lowers the limit once, then explains why it cannot drop again', () => {
    renderPanel();
    fireEvent.click(button('Limit drops below 20%'));
    expect(screen.getByText('The Claude 5h limit dropped to 9%.')).toBeInTheDocument();
    expect(button('Limit drops below 20%')).toBeDisabled();
    expect(button('Limit drops below 20%')).toHaveAccessibleDescription(/already below 20%/);
  });

  it('disables the agent events and explains why when no agent is running', () => {
    renderPanel(INITIAL_RUNS.filter((run) => run.status.state !== 'running'));
    for (const name of ['Agent asks a question', 'Run becomes ready']) {
      expect(button(name)).toBeDisabled();
      expect(button(name)).toHaveAccessibleDescription(/No agent is running/);
    }
    expect(button('Limit drops below 20%')).toBeEnabled();
  });
});
