import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { provideSessionFiles, type SessionFilesStore } from '@/store/sessionFiles';
import { FilesFact } from './FilesFact';

type Watch = SessionFilesStore['watchPath'];

let watched: Record<string, { path: (path: string | null) => void; problem: (problem: unknown) => void }> = {};
const stop = vi.fn<(id: string) => void>();
const watchPath: Watch = (id, path, problem) => {
  watched[id] = { path, problem };
  return () => stop(id);
};
const view = (sessionId: string) => provideSessionFiles({ watchPath })(<FilesFact sessionId={sessionId} />);
const answer = (id: string, path: string | null) => act(() => watched[id]?.path(path));
const fail = (id: string) => act(() => watched[id]?.problem(new Error('offline')));

beforeEach(() => {
  watched = {};
  stop.mockClear();
});
afterEach(() => vi.unstubAllGlobals());

it('shows the folder and copies its path', async () => {
  const writeText = vi.fn(() => Promise.resolve());
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  render(view('a'));
  answer('a', '/data/My files/workspace');
  expect(screen.getByText('/data/My files/workspace')).toBeInTheDocument();
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Copy path of the files' }));
    await Promise.resolve();
  });
  expect(writeText).toHaveBeenCalledWith('/data/My files/workspace');
});

it('offers no path while there is no folder, and after it was deleted', () => {
  render(view('a'));
  answer('a', null);
  expect(screen.getByText('None now')).toBeInTheDocument();
  answer('a', '/data/a');
  expect(screen.getByText('/data/a')).toBeInTheDocument();
  answer('a', null);
  expect(screen.getByText('None now')).toBeInTheDocument();
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});

it('never shows the folder of another session, and stops watching it', () => {
  const { rerender } = render(view('a'));
  answer('a', '/data/a');
  rerender(view('b'));
  expect(stop).toHaveBeenCalledExactlyOnceWith('a');
  expect(screen.getByText('Loading…')).toBeInTheDocument();
  fail('b');
  expect(screen.queryByText('/data/a')).not.toBeInTheDocument();
  answer('b', '/data/b');
  expect(screen.getByText('/data/b')).toBeInTheDocument();
});

it('says when the path cannot be read, and that one it knows may be old', () => {
  render(view('a'));
  fail('a');
  expect(screen.getByText('The path could not be read: offline')).toBeInTheDocument();
  answer('a', '/data/a');
  expect(screen.queryByText(/last known path/)).not.toBeInTheDocument();
  fail('a');
  expect(screen.getByText('/data/a')).toBeInTheDocument();
  expect(screen.getByText('This is the last known path. It could not be read again: offline')).toBeInTheDocument();
  answer('a', '/data/a');
  expect(screen.queryByText(/last known path/)).not.toBeInTheDocument();
});
