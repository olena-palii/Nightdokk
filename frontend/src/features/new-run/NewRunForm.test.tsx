import { chooseValue, openList } from '@/test/select';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { INITIAL_STAGE_DEFINITIONS } from '@/mocks/stageDefinitions';
import { PrototypeStoreProvider } from '@/prototype/store';
import { NewRunForm } from './NewRunForm';
import type { NewRunInput } from './newRunTypes';

function setup(only?: 'job') {
  const onCreate = vi.fn<(input: NewRunInput) => void>();
  render(
    <PrototypeStoreProvider>
      <NewRunForm only={only} onCreate={onCreate} onCancel={() => {}} />
    </PrototypeStoreProvider>,
  );
  return onCreate;
}

const task = () => screen.getByRole('textbox', { name: 'Task' });

const optionNames = () =>
  openList(screen.getByLabelText('Profile'))
    .getAllByRole('option')
    .map((option) => option.textContent);

function store(marks: { default: string; deprecated: string[] }) {
  const saved = ['steady', 'thrifty'].map((name) => ({ name, stages: INITIAL_STAGE_DEFINITIONS }));
  window.localStorage.setItem('nightdokk.prototype.orchestrator-profiles', JSON.stringify({ saved, draft: null, ...marks }));
}

describe('NewRunForm', () => {
  beforeEach(() => window.localStorage.clear());

  it('offers the default profile first and preselects it', () => {
    store({ default: 'thrifty', deprecated: [] });
    setup();
    expect(screen.getByLabelText('Profile')).toHaveAttribute('data-value', 'thrifty');
    expect(optionNames().slice(0, 2)).toEqual(['thriftyDefault', 'steady']);
  });

  it('does not offer a deprecated profile', () => {
    store({ default: 'thrifty', deprecated: ['steady'] });
    setup();
    expect(screen.getByLabelText('Profile')).toHaveAttribute('data-value', 'thrifty');
    const offered = optionNames();
    expect(offered).toContain('thriftyDefault');
    expect(offered).not.toContain('steady');
  });

  it('starts a run on the default profile with Settings limits and main as base', () => {
    const onCreate = setup();
    expect(screen.getByRole('button', { name: 'Start run' })).toBeDisabled();
    fireEvent.change(task(), { target: { value: 'Fix the export' } });
    expect(screen.getByLabelText('Profile')).toHaveAttribute('data-value', 'Standard');
    expect(screen.getByLabelText('Base branch')).toHaveValue('main');
    fireEvent.click(screen.getByRole('button', { name: 'Start run' }));
    const input = onCreate.mock.calls[0]?.[0];
    expect(input).toMatchObject({
      kind: 'orchestrator',
      profile: { name: 'Standard' },
      prompt: 'Fix the export',
      base: 'main',
      limits: { maxRounds: 7, maxBudgetUsd: 5 },
    });
    expect(screen.queryByText(/skip/i)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Agent' })).not.toBeInTheDocument();
    for (const name of ['Provider', 'Model', 'Effort']) expect(screen.queryByLabelText(name)).not.toBeInTheDocument();
  });

  it('offers only the efforts of the chosen model and resets one it does not support', () => {
    const onCreate = setup('job');
    chooseValue(screen.getByLabelText('Effort'), 'max');
    chooseValue(screen.getByLabelText('Provider'), 'codex');
    expect(screen.getByLabelText('Model')).toHaveAttribute('data-value', 'gpt-sol');
    expect(screen.getByLabelText('Effort')).toHaveAttribute('data-value', 'medium');
    expect(openList(screen.getByLabelText('Effort')).queryByRole('option', { name: 'Max' })).toBeNull();
    expect(screen.getByLabelText('Tokens')).toBeVisible();
    fireEvent.change(task(), { target: { value: 'Add a test' } });
    fireEvent.click(screen.getByRole('button', { name: 'Start agent' }));
    expect(onCreate.mock.calls[0]?.[0]).toMatchObject({
      kind: 'job',
      model: 'gpt-sol',
      effort: 'medium',
      profile: { name: 'Standard' },
    });
  });
});
