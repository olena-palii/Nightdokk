import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, expect, it } from 'vitest';
import { PrototypeApp } from '@/prototype/PrototypeShell';

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
});

const columns = () => screen.getAllByRole('columnheader').map((header) => header.textContent);

it('hides Project when only one project is chosen', () => {
  window.location.hash = '#/agents/requests';
  render(<PrototypeApp />);
  expect(columns()).toContain('Project');
  fireEvent.click(within(screen.getByRole('group', { name: 'Project filter' })).getByRole('button', { name: 'GrandCapital' }));
  expect(columns()).toContain('Stage');
  expect(columns()).not.toContain('Project');
});

it('says that a run plans, and names the stage of a run that works', () => {
  window.location.hash = '#/agents/orchestrators';
  render(<PrototypeApp />);
  const text = (id: string) => screen.getByText(id).closest('tr')?.textContent;
  expect(text('run-121')).toContain('Planning · Reading the code');
  expect(screen.getAllByText('Work', { selector: 'td span' }).length).toBeGreaterThan(0);
});

it('tells in the open run what its row leaves out: the blocked tasks and where a session came from', () => {
  window.location.hash = '#/agents/requests/run-108/overview';
  const { unmount } = render(<PrototypeApp />);
  expect(screen.getByText('Blocks 1 task').closest('table')).toBeNull();
  unmount();
  window.location.hash = '#/sessions/active/term-91c2/overview';
  render(<PrototypeApp />);
  expect(screen.getByText('Terminal · read-only').closest('table')).toBeNull();
});
