import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PrototypeStoreProvider } from '@/prototype/store';
import { useBoardsStore } from '@/store/boards';
import { useInboxStore } from '@/store/inbox';
import { InboxManagerBot } from './InboxManagerBot';

function Stored() {
  const { boards, stories, tasks } = useBoardsStore();
  const { inbox } = useInboxStore();
  const lists = {
    Inbox: inbox.map((item) => item.id),
    Boards: boards.map((board) => board.name),
    Stories: stories.map((story) => story.title),
    Tasks: tasks.map((task) => task.title),
  };
  return Object.entries(lists).map(([name, items]) => (
    <ul key={name} aria-label={name}>
      {items.map((item, index) => (
        <li key={index}>{item}</li>
      ))}
    </ul>
  ));
}

const stored = (name: string) =>
  within(screen.getByRole('list', { name }))
    .getAllByRole('listitem')
    .map((item) => item.textContent);

describe('InboxManagerBot', () => {
  it('opens from the floating launcher, summarizes inbox, and closes', () => {
    render(
      <PrototypeStoreProvider>
        <InboxManagerBot />
      </PrototypeStoreProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Open Pip · Inbox Manager' }));
    expect(screen.getByRole('dialog', { name: 'Pip · Inbox Manager' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Summarize inbox' }));
    expect(screen.getByText(/2 inbox items waiting:/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Close Pip · Inbox Manager' }));
    expect(screen.queryByRole('dialog', { name: 'Pip · Inbox Manager' })).not.toBeInTheDocument();
  });

  it('auto-triages the top inbox item and creates boards or stories on command', () => {
    render(
      <PrototypeStoreProvider>
        <InboxManagerBot defaultOpen />
        <Stored />
      </PrototypeStoreProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Auto-triage top' }));
    expect(screen.getByText(/Triaged "Add keyboard shortcut/)).toBeInTheDocument();
    expect(stored('Inbox')).toEqual(['inb-2']);
    expect(stored('Tasks')).toContain('Add keyboard shortcut (Cmd+K) for quick feature-flag toggle in dev mode');

    const input = screen.getByLabelText('Ask Pip · Inbox Manager');
    fireEvent.change(input, { target: { value: 'create board: Security Audit' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    expect(screen.getByText(/Created board "Security Audit"/)).toBeInTheDocument();
    expect(stored('Boards')).toContain('Security Audit');

    fireEvent.change(input, { target: { value: 'create story: Harden mount rules' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    expect(screen.getByText(/Created story "Harden mount rules"/)).toBeInTheDocument();
    expect(stored('Stories')).toContain('Harden mount rules');
  });
});
