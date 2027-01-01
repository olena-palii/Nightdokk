import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { PrototypeStoreProvider } from '@/prototype/store';
import { NoteActions } from './NoteActions';
import { VaultActions } from './VaultActions';
import { useNotesStore } from '@/store/notes';

function Harness() {
  const { notes } = useNotesStore();
  const [noteId, setNoteId] = useState<string | null>(null);
  const note = notes.find((item) => item.id === noteId);
  return (
    <>
      <VaultActions onCreated={setNoteId} />
      {note ? (
        <article aria-label={note.title}>
          <NoteActions note={note} onOpenRun={() => {}} />
        </article>
      ) : null}
    </>
  );
}

function openDialog() {
  fireEvent.click(screen.getByRole('button', { name: 'New note' }));
}

function enterTitle(title: string) {
  fireEvent.change(screen.getByRole('textbox', { name: 'Title' }), { target: { value: title } });
}

describe('VaultActions', () => {
  beforeEach(() => {
    render(
      <PrototypeStoreProvider>
        <Harness />
      </PrototypeStoreProvider>,
    );
  });

  it('links to the vault', () => {
    expect(screen.getByRole('link', { name: 'Open vault in Obsidian' })).toHaveAttribute('href', 'obsidian://open?vault=Nightdokk-Vault');
  });

  it('creates a note in the Notes folder, reports its id, and closes', () => {
    openDialog();
    enterTitle('  Retry rules  ');
    expect(screen.queryByRole('combobox', { name: 'Project' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Create note' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('article', { name: 'Retry rules' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open note in Obsidian' })).toHaveAttribute(
      'href',
      'obsidian://open?vault=Nightdokk-Vault&file=Notes%2Fretry-rules.md',
    );
  });

  it('needs a title', () => {
    openDialog();
    expect(screen.getByRole('button', { name: 'Create note' })).toBeDisabled();
    enterTitle('   ');
    expect(screen.getByRole('button', { name: 'Create note' })).toBeDisabled();
  });

  it('forgets the draft when cancelled', () => {
    openDialog();
    enterTitle('Never mind');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('article')).not.toBeInTheDocument();
    openDialog();
    expect(screen.getByRole('textbox', { name: 'Title' })).toHaveValue('');
  });
});
