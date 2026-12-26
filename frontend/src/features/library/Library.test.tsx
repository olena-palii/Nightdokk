import { chooseValue, openList } from '@/test/select';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, expect, it } from 'vitest';
import { PrototypeApp } from '@/prototype/PrototypeShell';

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.location.hash = '#/library';
});

it('keeps switches and version edits across navigation without rewriting historical versions', async () => {
  render(<PrototypeApp />);
  fireEvent.click(screen.getByRole('switch', { name: 'Enable coder' }));
  fireEvent.click(screen.getAllByRole('link', { name: 'coder' })[0] ?? screen.getByText('coder'));
  expect(await screen.findByRole('heading', { name: 'Agent · coder', level: 1 })).toBeVisible();
  expect(screen.getByRole('switch', { name: 'Enable coder' })).not.toBeChecked();
  fireEvent.click(screen.getByText('Edit instructions'));
  fireEvent.change(screen.getByLabelText('Instructions'), { target: { value: 'Verify all acceptance criteria.' } });
  fireEvent.click(screen.getByText('Save as new main version'));
  const picker = screen.getByRole('combobox', { name: 'Preview version' });
  expect(picker).toHaveTextContent('v3 · Main');
  chooseValue(picker, 'v1');
  expect(openList(picker).getByRole('option', { name: 'v3 · Main' })).toBeInTheDocument();
  fireEvent.keyDown(picker, { key: 'Escape' });
  const document = within(screen.getByRole('article', { name: 'coder.md' }));
  expect(document.getByText('Implement the agreed change within the project conventions.')).toBeVisible();
  expect(document.queryByText('Verify all acceptance criteria.')).toBeNull();
  fireEvent.click(screen.getByText('Make v1 main'));
  expect(screen.getByRole('combobox', { name: 'Preview version' })).toHaveTextContent('v1 · Main');
  fireEvent.click(screen.getByText(/Runs using v1/));
  fireEvent.click(screen.getByRole('button', { name: 'run-104' }));
  expect(screen.getByRole('tab', { name: 'Effort', selected: true })).toBeVisible();
});

it('links each step to its agent and expands recorded skill usage', async () => {
  window.location.hash = '#/agents/orchestrators/run-104/effort';
  render(<PrototypeApp />);
  const step = screen.getByLabelText('Skills for Build shared UI primitives');
  fireEvent.click(step);
  const details = step.closest('details');
  if (!details) throw new Error('Missing step disclosure');
  expect(within(details).getByRole('link', { name: 'design-review v1' })).toHaveAttribute('href', '#/library/design-review/v1');
  expect(details).toHaveTextContent(/8m.*tokens/);
  for (const link of screen.getAllByRole('link', { name: 'coder v1' })) {
    expect(link).toHaveAttribute('href', '#/library/coder/v1');
  }
  fireEvent.click(within(details).getByRole('link', { name: 'design-review v1' }));
  expect(await screen.findByRole('heading', { name: 'Skill · design-review', level: 1 })).toBeVisible();
  expect(screen.getByRole('combobox', { name: 'Preview version' })).toHaveAttribute('data-value', 'v1');
  expect(
    openList(screen.getByRole('combobox', { name: 'Preview version' })).getByRole('option', { name: 'v2 · Main' }),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '← Back to Agents' }));
  expect(window.location.hash).toBe('#/agents/orchestrators/run-104/effort');
});

it('returns to the same Prevention report after inspecting an agent version', async () => {
  window.location.hash = '#/issues/tags';
  render(<PrototypeApp />);
  fireEvent.click(screen.getByRole('button', { name: 'Report for ui-tokens' }));
  const report = screen.getByRole('region', { name: 'Prevention report: ui-tokens' });
  fireEvent.click(within(report).getAllByRole('link', { name: 'coder' })[0] ?? screen.getByText('coder'));
  await screen.findByRole('heading', { name: 'Agent · coder' });
  chooseValue(screen.getByLabelText('Preview version'), 'v1');
  fireEvent.click(screen.getByRole('button', { name: '← Back to Prevention report' }));
  expect(screen.getByRole('region', { name: 'Prevention report: ui-tokens' })).toBeVisible();
});

it('opens the issue log filtered to the selected association', async () => {
  window.location.hash = '#/library/design-review';
  render(<PrototypeApp />);
  fireEvent.click(screen.getByRole('link', { name: 'View ui-tokens issues' }));
  await screen.findByRole('heading', { name: 'Issues' });
  expect(screen.getByText('Hardcoded hex colors leaked into prototype4 CSS')).toBeVisible();
  expect(screen.queryByText(/Agent looped 3×/)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Clear filter' }));
  expect(screen.getByText(/Agent looped 3×/)).toBeVisible();
});

it('opens saved history when a run has been cleaned up', () => {
  window.location.hash = '#/library/coder/v1';
  render(<PrototypeApp />);
  fireEvent.click(screen.getByText(/Runs using v1/));
  fireEvent.click(screen.getByRole('button', { name: 'run-098' }));
  expect(screen.getByRole('dialog', { name: 'Run history · run-098' })).toHaveTextContent('Load chimes');
});
