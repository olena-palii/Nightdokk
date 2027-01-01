import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StartRefused } from '@/domain/startRefused';
import { provideOrchestratorRuns, type OrchestratorRunsStore } from '@/store/orchestratorRuns';
import { StartRunDialog } from './StartRunDialog';

const start = vi.fn<OrchestratorRunsStore['start']>();
const store: OrchestratorRunsStore = { connection: 'live', answered: true, runs: [], readAgain: () => undefined, start };
const openDialog = () =>
  render(provideOrchestratorRuns(store)(<StartRunDialog open onStarted={() => undefined} onClose={() => undefined} />));
const type = (value: string) => fireEvent.change(screen.getByRole('textbox', { name: 'Task' }), { target: { value } });
const press = () =>
  act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Start orchestrator' }));
    await Promise.resolve();
  });
const keys = () => start.mock.calls.map(([, , key]) => key);
const lost = () => start.mockRejectedValue(new TypeError('Failed to fetch'));
const storageIsFull = () =>
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('full', 'QuotaExceededError');
  });

beforeEach(() => {
  window.localStorage.clear();
  start.mockReset();
  lost();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('the key of a run being started', () => {
  it('is sent again after no clear answer, also after a reload', async () => {
    openDialog();
    type('Fix the login');
    await press();
    cleanup();
    openDialog();
    await press();

    expect(keys()).toHaveLength(2);
    expect(keys()[1]).toBe(keys()[0]);
  });

  it.each([
    ['the run started', () => start.mockResolvedValueOnce('run')],
    ['Nightdokk refused it', () => start.mockRejectedValueOnce(new StartRefused('Podman does not answer'))],
    ['the field was emptied', () => undefined],
  ])('is a new one after %s', async (_, first) => {
    first();
    openDialog();
    type('Fix the login');
    await press();
    type('');
    type('Fix the login');
    await press();

    expect(keys()[1]).not.toBe(keys()[0]);
  });

  it('is a new one for another task', async () => {
    openDialog();
    type('Fix the login');
    await press();
    type('Fix the logout');
    await press();

    expect(keys()[1]).not.toBe(keys()[0]);
  });

  it('is kept when the browser can no longer replace what it stored', async () => {
    openDialog();
    type('Fix the login');
    await press();
    storageIsFull();
    type('Fix the logout');
    await press();
    await press();

    expect(keys()[2]).toBe(keys()[1]);
  });
});
