import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PrototypeApp } from '@/prototype/PrototypeShell';

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function open(hash: string) {
  window.history.replaceState(null, '', `/${hash}`);
  render(<PrototypeApp />);
}

function goTo(hash: string) {
  window.history.replaceState(null, '', hash);
  fireEvent(window, new HashChangeEvent('hashchange'));
}

const company = (name: string) => within(screen.getByRole('listitem', { name }));
const press = (name: string, button: string) => fireEvent.click(company(name).getByRole('button', { name: button }));
const use = (name: string) => company(name).getByRole('switch', { name: `Use ${name}` });
const bar = (name: string) => screen.getByRole('group', { name: `${name} limits` });

function paste(name: string, field: string, code: string) {
  fireEvent.change(company(name).getByRole('textbox', { name: field }), { target: { value: code } });
  press(name, 'Continue');
}

it('signs in with a pasted code, and the bottom bar and Home agree', () => {
  open('#/home');
  expect(screen.getByText('Antigravity is signed out')).toBeVisible();
  goTo('#/settings/accounts');
  expect(bar('antigravity')).toHaveTextContent('signed out');

  press('Antigravity', 'Sign in');
  paste('Antigravity', 'Code or address', '   ');
  expect(company('Antigravity').getByText('Signing in')).toBeVisible();
  paste('Antigravity', 'Code or address', 'https://example.test/?code=abc');

  expect(company('Antigravity').getByText('Works · Pro')).toBeVisible();
  expect(bar('antigravity')).not.toHaveTextContent('signed out');
  goTo('#/home');
  expect(screen.queryByText('Antigravity is signed out')).not.toBeInTheDocument();
});

it('says that a code is wrong and lets you try again', () => {
  open('#/settings/accounts');
  press('Antigravity', 'Sign in');
  paste('Antigravity', 'Code or address', 'old');
  expect(company('Antigravity').getByRole('alert')).toHaveTextContent('This code is wrong or too old.');
  press('Antigravity', 'Try again');
  expect(company('Antigravity').getByRole('textbox', { name: 'Code or address' })).toHaveValue('');
  press('Antigravity', 'Cancel');
  expect(company('Antigravity').getByText('Signed out')).toBeVisible();
});

it('signs in to Codex once you finish on its page', () => {
  vi.useFakeTimers();
  const opened = vi.spyOn(window, 'open').mockReturnValue(null);
  open('?accounts=signed-out#/settings/accounts');
  press('Codex', 'Sign in');
  expect(company('Codex').getByText('WXYZ-1234')).toBeVisible();
  act(() => {
    vi.advanceTimersByTime(10_000);
  });
  expect(company('Codex').getByText('Signing in')).toBeVisible();

  press('Codex', 'Open page');
  expect(opened).toHaveBeenCalledWith('https://auth.openai.com/', '_blank', 'noopener,noreferrer');
  act(() => {
    vi.advanceTimersByTime(3000);
  });
  expect(company('Codex').getByText('No limit left, until 19:40')).toBeVisible();
});

it('asks before it signs out an account that agents work with, and says how many', () => {
  open('#/settings/accounts');
  press('Claude', 'Sign out');
  const question = within(screen.getByRole('dialog', { name: 'Sign out of Claude?' }));
  expect(question.getByText(/^9 agents work with this account\. They stop and wait\./)).toBeVisible();
  fireEvent.click(question.getByRole('button', { name: 'Cancel' }));
  expect(company('Claude').getByText('Works · Max')).toBeVisible();

  press('Claude', 'Sign out');
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Sign out of Claude?' })).getByRole('button', { name: 'Sign out' }));
  expect(company('Claude').getByText('Signed out')).toBeVisible();
  expect(bar('claude')).toHaveTextContent('signed out');
});

it('switches a company off at once, and keeps the last one on', () => {
  open('#/settings/accounts');
  fireEvent.click(use('Codex'));
  expect(screen.queryByRole('dialog', { name: /Codex/ })).not.toBeInTheDocument();
  expect(company('Codex').getByText('Off')).toBeVisible();
  expect(bar('codex')).toHaveTextContent('off');

  fireEvent.click(use('Antigravity'));
  expect(use('Claude')).toBeDisabled();
  expect(company('Claude').getByText('At least one company stays on.')).toBeVisible();

  fireEvent.click(use('Codex'));
  expect(company('Codex').getByText('No limit left, until 19:40')).toBeVisible();
  expect(use('Claude')).toBeEnabled();
});

it('marks the models of a company that is off where they are chosen', () => {
  open('#/settings/accounts');
  fireEvent.click(use('Claude'));
  goTo('#/sessions');
  fireEvent.click(screen.getByRole('button', { name: 'Create new' }));
  const form = within(screen.getByRole('dialog'));
  expect(form.getByRole('combobox', { name: 'Provider' })).toHaveTextContent('ClaudeOff');
  expect(form.getByRole('combobox', { name: 'Model' })).toHaveTextContent('SonnetOff');
});

it('does not take a reply for a run that waits for a sign-in', () => {
  open('#/settings/accounts');
  press('Claude', 'Sign out');
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Sign out' }));
  goTo('#/runs/orchestrators');
  fireEvent.click(screen.getByRole('button', { name: /^Open .* Manager$/ }));
  const box = screen.getByRole('textbox', { name: /^Ask / });
  fireEvent.change(box, { target: { value: 'reply run-114: go on' } });
  fireEvent.keyDown(box, { key: 'Enter' });
  expect(screen.getByText(/run-114 waits for a sign-in\./)).toBeInTheDocument();
});

it('marks a company that is off in the versions of a blind test', () => {
  open('#/settings/accounts');
  fireEvent.click(use('Claude'));
  goTo('#/blind-tests/new');
  expect(screen.getByRole('combobox', { name: 'Version 1 provider' })).toHaveTextContent('ClaudeOff');
});

it('leads from the popup of the bottom bar to the tab', () => {
  open('?accounts=signed-out#/projects');
  fireEvent.click(screen.getByRole('button', { name: 'Show provider limits' }));
  const details = within(screen.getByRole('group', { name: 'Provider limits in detail' }));
  expect(details.queryByText(/npm run/)).not.toBeInTheDocument();
  const claude = within(details.getByRole('region', { name: 'claude limits in detail' }));
  expect(claude.getByRole('link', { name: 'Open Accounts' })).toHaveAttribute('href', '#/settings/accounts');
});
