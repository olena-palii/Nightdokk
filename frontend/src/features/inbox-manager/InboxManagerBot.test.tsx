import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PrototypeStoreProvider } from '@/prototype/store';
import { InboxManagerBot } from './InboxManagerBot';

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
      </PrototypeStoreProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Auto-triage top' }));
    expect(screen.getByText(/Triaged "Add keyboard shortcut/)).toBeInTheDocument();

    const input = screen.getByLabelText('Ask Pip · Inbox Manager');
    fireEvent.change(input, { target: { value: 'create board: Security Audit' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    expect(screen.getByText(/Created board "Security Audit"/)).toBeInTheDocument();

    fireEvent.change(input, { target: { value: 'create story: Harden mount rules' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    expect(screen.getByText(/Created story "Harden mount rules"/)).toBeInTheDocument();
  });
});
