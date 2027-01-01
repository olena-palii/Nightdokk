import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StartRunDialog } from '@/features/orchestrator-runs/StartRunDialog';
import { provideOrchestratorRuns, type OrchestratorRunsStore } from '@/store/orchestratorRuns';
import { dropUnsentKey, forgetOldUnsent, keyOfUnsent, readUnsent, writeUnsent } from './unsentText';

const start = vi.fn<OrchestratorRunsStore['start']>();
const store: OrchestratorRunsStore = { connection: 'live', answered: true, runs: [], readAgain: () => undefined, start };
const openDialog = () =>
  render(provideOrchestratorRuns(store)(<StartRunDialog open onStarted={() => undefined} onClose={() => undefined} />));
const field = () => screen.getByRole('textbox', { name: 'Task' });
const type = (value: string) => fireEvent.change(field(), { target: { value } });
const press = () => fireEvent.click(screen.getByRole('button', { name: 'Start orchestrator' }));

function pendingStart() {
  let done: (id: string) => void = () => undefined;
  let fail: (error: Error) => void = () => undefined;
  start.mockReturnValueOnce(
    new Promise((resolve, reject) => {
      done = resolve;
      fail = reject;
    }),
  );
  const finish = (end: () => void) =>
    act(async () => {
      end();
      await Promise.resolve();
    });
  return { done: () => finish(() => done('run')), fail: () => finish(() => fail(new Error('offline'))) };
}

beforeEach(() => window.localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe('a text that is not sent yet', () => {
  it('is there again after the page was closed without warning', () => {
    const { unmount } = openDialog();
    type('Fix the login');
    unmount();
    openDialog();
    expect(field()).toHaveValue('Fix the login');
  });

  it('is gone once it was sent', async () => {
    const { unmount } = openDialog();
    type('Fix the login');
    const sending = pendingStart();
    press();
    await sending.done();
    unmount();
    openDialog();
    expect(field()).toHaveValue('');
  });

  it.each(['done', 'fail'] as const)('keeps what you typed while the text before was sent: %s', async (end) => {
    openDialog();
    type('First');
    const sending = pendingStart();
    press();
    type('Second');
    await sending[end]();
    expect(field()).toHaveValue('Second');
    expect(readUnsent('new-run')).toBe('Second');
  });

  it('keeps the key of a newer sending when an older one answers late', () => {
    writeUnsent('new-run', 'First');
    const old = keyOfUnsent('new-run');
    writeUnsent('new-run', 'Second');
    const newer = keyOfUnsent('new-run');
    dropUnsentKey('new-run', old);
    expect(keyOfUnsent('new-run')).toBe(newer);
  });

  it('stays after a failed sending', async () => {
    openDialog();
    type('First');
    const sending = pendingStart();
    press();
    await sending.fail();
    expect(readUnsent('new-run')).toBe('First');
  });

  it('follows what you type in another tab', () => {
    openDialog();
    window.localStorage.setItem('nightdokk:unsent:new-run', JSON.stringify({ text: 'From the other tab', at: Date.now() }));
    act(() => {
      window.dispatchEvent(new StorageEvent('storage'));
    });
    expect(field()).toHaveValue('From the other tab');
  });

  it('can still be typed and sent when the browser stores nothing', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    openDialog();
    type('Fix the login');
    expect(field()).toHaveValue('Fix the login');
    const sending = pendingStart();
    press();
    await sending.done();
    expect(field()).toHaveValue('');
  });

  it('is removed after 30 days, and nothing else is', () => {
    const day = 24 * 60 * 60 * 1000;
    writeUnsent('old', 'text');
    window.localStorage.setItem('nightdokk:unsent:broken', '{');
    window.localStorage.setItem('nightdokk:appearance', 'dark');
    forgetOldUnsent(Date.now() + 29 * day);
    expect(readUnsent('old')).toBe('text');
    forgetOldUnsent(Date.now() + 31 * day);
    expect(Object.keys(window.localStorage)).toEqual(['nightdokk:appearance']);
  });
});
