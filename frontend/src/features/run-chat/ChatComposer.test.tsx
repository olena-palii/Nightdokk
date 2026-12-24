import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { INITIAL_RUNS } from '@/mocks/mockData';
import { PrototypeStoreProvider } from '@/prototype/store';
import { RunChat } from './RunChat';

const found = INITIAL_RUNS.find(({ id }) => id === 'run-102');
if (!found) throw new Error('run-102 is missing');
const run = found;

function renderChat() {
  render(
    <PrototypeStoreProvider>
      <RunChat run={run} session onChanges={vi.fn()} />
    </PrototypeStoreProvider>,
  );
  return screen.getByRole('textbox', { name: 'Message Session agent' });
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('takes dropped files, refuses ones over the limit, and gives back the last with Backspace', () => {
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:test', revokeObjectURL: () => undefined }));
  const input = renderChat();
  const big = new File(['x'], 'huge.mov');
  Object.defineProperty(big, 'size', { value: 25 * 1024 * 1024 });
  fireEvent.drop(input.parentElement ?? input, { dataTransfer: { files: [new File(['x'], 'log.txt'), big], types: ['Files'] } });
  expect(screen.getByRole('button', { name: 'Remove log.txt' })).toBeInTheDocument();
  expect(screen.getByRole('alert')).toHaveTextContent('huge.mov is larger than 20 MB.');
  fireEvent.keyDown(input, { key: 'Backspace' });
  expect(screen.queryByRole('button', { name: 'Remove log.txt' })).toBeNull();
});

it('keeps the message when sending fails', () => {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  const input = renderChat();
  fireEvent.change(input, { target: { value: 'Check the lock file' } });
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(screen.getByRole('alert')).toHaveTextContent('You are offline');
  expect(input).toHaveValue('Check the lock file');
});

it('shows a session started in Claude Desktop read-only', () => {
  const desktop = INITIAL_RUNS.find(({ id }) => id === 'desk-7f3a');
  if (!desktop) throw new Error('desk-7f3a is missing');
  render(
    <PrototypeStoreProvider>
      <RunChat run={desktop} session onChanges={vi.fn()} />
    </PrototypeStoreProvider>,
  );
  expect(screen.queryByRole('textbox', { name: /Message/ })).toBeNull();
  expect(screen.getByText(/Started in Claude Desktop/)).toBeInTheDocument();
});
