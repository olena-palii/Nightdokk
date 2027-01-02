import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { PrototypeApp } from '@/prototype/PrototypeShell';
import { PrototypeStoreProvider } from '@/prototype/store';
import { useRunsStore } from '@/store/runs';
import { RunChat } from '@/features/run-chat/RunChat';

function Chat({ id, skip = 0 }: { id: string; skip?: number }) {
  const run = useRunsStore().runs.find((item) => item.id === id);
  return run ? <RunChat run={{ ...run, stream: run.stream.slice(skip) }} session={false} onChanges={vi.fn()} /> : null;
}

const open = (id: string) =>
  render(
    <PrototypeStoreProvider>
      <Chat id={id} />
    </PrototypeStoreProvider>,
  );

it('names who wrote each message, and links the name of a manager or the lead', () => {
  open('run-114');
  const log = within(screen.getByRole('log', { name: 'Conversation' }));
  expect(log.getAllByText('Run agent').length).toBeGreaterThan(0);
  expect(log.getByRole('link', { name: 'GrandCapital lead' })).toHaveAttribute('href', '#/manager/lead-grand-capital/overview');
  expect(log.getByRole('link', { name: 'GrandCapital lead' }).closest('strong')).toHaveTextContent('GrandCapital lead · Project lead');
  expect(log.getAllByRole('link', { name: 'Statement import' })).toHaveLength(2);
  expect(log.getByText('Waiting')).toBeVisible();
  expect(log.queryByRole('button', { name: 'Take back' })).toBeNull();
});

it('lets you change your waiting message and take it back', () => {
  open('run-114');
  fireEvent.change(screen.getByLabelText('Message Run agent'), { target: { value: 'Count the rows' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
  fireEvent.change(screen.getByLabelText('Change the message'), { target: { value: 'Count all rows' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(screen.getByText('Count all rows')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Take back' }));
  expect(screen.queryByText('Count all rows')).toBeNull();
  expect(screen.getByLabelText('Message Run agent')).toHaveFocus();
});

it('keeps an open editor on its message when a message before it goes', () => {
  const shown = (skip: number) => (
    <PrototypeStoreProvider>
      <Chat id="run-114" skip={skip} />
    </PrototypeStoreProvider>
  );
  const { rerender } = render(shown(0));
  fireEvent.change(screen.getByLabelText('Message Run agent'), { target: { value: 'Count the rows' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
  rerender(shown(1));
  expect(screen.getByLabelText('Change the message')).toHaveValue('Count the rows');
});

it('opens the chat of a manager from its name', async () => {
  window.location.hash = '#/run/run-114/chat';
  render(<PrototypeApp />);
  fireEvent.click(screen.getByRole('link', { name: 'GrandCapital lead' }));
  expect(await screen.findByRole('dialog', { name: 'GrandCapital lead' })).toBeVisible();
});

it('closes the chat of a cancelled run, and marks what was not delivered', () => {
  open('run-120');
  expect(screen.getByText('Not delivered')).toBeVisible();
  expect(screen.getByText('Cancelled · Read-only conversation')).toBeVisible();
  expect(screen.queryByRole('textbox')).toBeNull();
});
