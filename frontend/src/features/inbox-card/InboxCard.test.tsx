import { chooseValue } from '@/test/select';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PrototypeStoreProvider } from '@/prototype/store';
import { InboxCard } from './InboxCard';
import { useInboxStore } from '@/store/inbox';
import { useNotesStore } from '@/store/notes';

function Inbox() {
  const { inbox, captureToInbox, dismissInboxItem } = useInboxStore();
  const { notes } = useNotesStore();
  return (
    <>
      <button type="button" onClick={() => captureToInbox('', [new File(['png'], 'board.png', { type: 'image/png' })])}>
        Capture
      </button>
      {inbox.map((item) => (
        <InboxCard key={item.id} item={item} onDismiss={dismissInboxItem} />
      ))}
      <pre data-testid="note">{notes[0]?.body}</pre>
    </>
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('InboxCard', () =>
  it('shows a captured picture, moves it to another project, and keeps it in the note', () => {
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:test', revokeObjectURL: () => undefined }));
    render(
      <PrototypeStoreProvider>
        <Inbox />
      </PrototypeStoreProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Capture' }));

    expect(screen.getByRole('button', { name: 'Open board.png' })).toBeVisible();
    const project = screen.getByRole('combobox', { name: 'Project of "board.png"' });
    expect(project).toHaveAttribute('data-value', 'none');
    chooseValue(project, 'grand-capital');
    expect(project).toHaveAttribute('data-value', 'grand-capital');

    fireEvent.click(screen.getByRole('button', { name: 'Turn "board.png" into a note' }));
    expect(screen.queryByRole('button', { name: 'Open board.png' })).not.toBeInTheDocument();
    expect(screen.getByTestId('note')).toHaveTextContent('![[attachments/board.png]]');
  }));
