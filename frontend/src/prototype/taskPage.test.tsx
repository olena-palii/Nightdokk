import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, expect, it } from 'vitest';
import { chooseValue } from '@/test/select';
import { PrototypeApp } from './PrototypeShell';

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
});

function open(hash: string) {
  window.history.replaceState(null, '', hash);
  render(<PrototypeApp />);
}

function goTo(hash: string) {
  window.history.replaceState(null, '', hash);
  fireEvent(window, new HashChangeEvent('hashchange'));
}

const details = () => within(screen.getByRole('region', { name: 'Details' }));

it('changes the status and the type of a task in full view, opens its story in full view, and its board shows the task there', () => {
  open('#/task/tsk-13');
  expect(screen.getByRole('heading', { level: 1, name: 'Quick capture form in top bar' })).toBeVisible();
  chooseValue(details().getByRole('combobox', { name: /^Type of/ }), 'bug');
  expect(details().getByRole('combobox', { name: /^Type of/ })).toHaveTextContent('Bug');
  chooseValue(details().getByRole('combobox', { name: /^Status of/ }), 'done');

  fireEvent.click(details().getByRole('link', { name: /Attention Center & Quick Capture/ }));
  expect(screen.getByRole('heading', { level: 1, name: 'Attention Center & Quick Capture' })).toBeVisible();
  expect(details().getByText('2/3 done')).toBeVisible();

  goTo('#/boards/brd-1');
  const done = within(screen.getByRole('region', { name: 'Attention Center & Quick Capture Done' }));
  expect(done.getByText('Quick capture form in top bar')).toBeVisible();
});

it('does not offer another status for a task whose status follows its agent', () => {
  open('#/task/tsk-10');
  expect(details().getByText('Review')).toBeVisible();
  expect(details().queryByRole('combobox', { name: /^Status of/ })).not.toBeInTheDocument();
});

it('opens a related task in full view from full view, and in the pane from the pane', () => {
  open('#/task/tsk-4');
  fireEvent.click(screen.getByRole('link', { name: 'Add Full-Page Review gallery page' }));
  expect(screen.getByRole('heading', { level: 1, name: 'Add Full-Page Review gallery page' })).toBeVisible();

  goTo('#/boards/brd-1');
  fireEvent.click(screen.getByRole('button', { name: 'Add Full-Page Review gallery page' }));
  const pane = within(screen.getByRole('region', { name: 'Details of Add Full-Page Review gallery page' }));
  fireEvent.click(pane.getByRole('tab', { name: /^Relations/ }));
  fireEvent.click(pane.getByRole('button', { name: 'Add Playwright visual smoke test' }));
  expect(screen.getByRole('region', { name: 'Details of Add Playwright visual smoke test' })).toBeVisible();
  expect(window.location.hash).toMatch(/^#\/boards/);
});

it('opens the full view of the task that is open beside the board', async () => {
  open('#/boards/brd-1');
  fireEvent.click(screen.getByRole('button', { name: 'Add Full-Page Review gallery page' }));
  const pane = within(screen.getByRole('region', { name: 'Details of Add Full-Page Review gallery page' }));
  fireEvent.click(pane.getByRole('button', { name: 'Full view' }));
  expect(await screen.findByRole('heading', { level: 1, name: 'Add Full-Page Review gallery page' })).toBeVisible();
  expect(window.location.hash).toBe('#/task/tsk-7');
});

it('offers to delete only your own comments', () => {
  open('#/task/tsk-4');
  const comments = () =>
    within(screen.getByRole('list', { name: 'Comments' }))
      .getAllByRole('listitem')
      .map((item) => item.textContent);
  const before = comments();
  expect(before).toHaveLength(3);
  fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
  expect(comments()).toEqual(before.slice(0, 2));
  expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
});
