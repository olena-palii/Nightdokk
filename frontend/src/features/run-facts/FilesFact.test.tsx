import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { provideSessionFiles, type SessionFilesStore } from '@/store/sessionFiles';
import { FilesFact } from './FilesFact';

const settle = () => act(async () => Promise.resolve());
const view = (readPath: SessionFilesStore['readPath'], sessionId: string, changedAt = '1') =>
  provideSessionFiles({ readPath })(<FilesFact sessionId={sessionId} changedAt={changedAt} />);
const writeText = vi.fn(() => Promise.resolve());

afterEach(() => vi.unstubAllGlobals());

it('shows the folder and copies its path', async () => {
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  render(view(() => Promise.resolve('/data/My files/workspace'), 'a'));
  await settle();
  expect(screen.getByText('/data/My files/workspace')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Copy path of the files' }));
  await settle();
  expect(writeText).toHaveBeenCalledWith('/data/My files/workspace');
});

it('finds the folder once the agent has it', async () => {
  const readPath = vi.fn<SessionFilesStore['readPath']>().mockResolvedValueOnce(null).mockResolvedValueOnce('/data/a');
  const { rerender } = render(view(readPath, 'a'));
  await settle();
  expect(screen.getByText('None now')).toBeInTheDocument();
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
  rerender(view(readPath, 'a', '2'));
  await settle();
  expect(screen.getByText('/data/a')).toBeInTheDocument();
});

it('never shows the folder of another session, also when its answer comes late', async () => {
  let answerA: (path: string) => void = () => undefined;
  const late = new Promise<string>((done) => {
    answerA = done;
  });
  const readPath = (id: string) => (id === 'a' ? late : Promise.resolve('/data/b'));
  const { rerender } = render(view(readPath, 'a'));
  rerender(view(readPath, 'b'));
  await settle();
  answerA('/data/a');
  await settle();
  expect(screen.getByText('/data/b')).toBeInTheDocument();
});

it('says when the path cannot be read', async () => {
  render(view(() => Promise.reject(new Error('offline')), 'a'));
  await settle();
  expect(screen.getByText('The path could not be read: offline')).toBeInTheDocument();
});
