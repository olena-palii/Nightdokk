import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { PrototypeApp } from '@/prototype/PrototypeShell';

const HEADS = [
  { id: 'run-109', state: 'queued', agent: 'Nori · Low cost', line: /waiting for a free worker/, status: /Queued/ },
  { id: 'run-108', state: 'failed', agent: 'Fern · Standard', line: /ran out of memory/, status: /Round \d+ \/ \d+ · Failed/ },
  {
    id: 'run-101',
    state: 'paused at a limit',
    agent: 'Nori · Standard',
    line: /paused on the Codex quota/,
    status: /Round \d+ \/ \d+ · /,
  },
  { id: 'run-111', state: 'done', agent: 'Nori · Standard', line: /Merged\./, status: /Round \d+ \/ \d+ · / },
  { id: 'run-107', state: 'in Agent review', agent: 'Dusk · Reviewer', line: /before I file my review/, status: /Round \d+ \/ \d+ · / },
  { id: 'run-117', state: 'at the round cap', agent: 'Fern · Double review', line: /out of rounds/, status: /Round 3 \/ 3 · / },
];

describe('the run head', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  it.each(HEADS)('names the agent and says what it is doing for $id when it is $state', ({ id, agent, line, status }) => {
    window.location.hash = `#/run/${id}/chat`;
    render(<PrototypeApp />);
    const head = within(screen.getByRole('group', { name: 'Run agent' }));
    expect(head.getByRole('button', { name: agent })).toBeVisible();
    fireEvent.click(screen.getByRole('tab', { name: 'Overview' }));
    expect(screen.getByRole('group', { name: 'Agent report' })).toHaveTextContent(line);
    expect(screen.getByRole('group', { name: 'Run status' })).toHaveTextContent(status);
  });

  it('speaks for the new state after you pause and cancel the run', () => {
    window.location.hash = '#/agents/orchestrators/run-114/chat';
    render(<PrototypeApp />);
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Overview' }));
    expect(screen.getByRole('group', { name: 'Agent report' })).toHaveTextContent(/Paused by you/);
    fireEvent.click(screen.getByRole('button', { name: 'Resume' }));
    expect(screen.getByRole('group', { name: 'Agent report' })).toHaveTextContent(/Back at it/);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel run' }));
    expect(screen.getByRole('group', { name: 'Agent report' })).toHaveTextContent(/You stopped me/);
  });
});
