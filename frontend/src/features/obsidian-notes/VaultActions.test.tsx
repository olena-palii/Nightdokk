import { chooseValue, openList } from '@/test/select';
import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { PrototypeStoreProvider } from '@/prototype/store';
import { NoteActions } from './NoteActions';
import { VaultActions } from './VaultActions';
import { useNotesStore } from '@/store/notes';
import { useProjectsStore } from '@/store/projects';

function Harness() {
  const { notes } = useNotesStore();
  const { projects, selectOnlyProject } = useProjectsStore();
  const [noteId, setNoteId] = useState<string | null>(null);
  const note = notes.find((item) => item.id === noteId);
  return (
    <>
      <button type="button" onClick={() => selectOnlyProject('grand-capital')}>
        Show one project
      </button>
      <VaultActions onCreated={setNoteId} />
      {note ? (
        <article aria-label={note.title}>
          <p>{projects.find((project) => project.id === note.projectId)?.name ?? 'Unassigned'}</p>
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

  it('creates a note in a project, reports its id, and closes', () => {
    openDialog();
    enterTitle('  Retry rules  ');
    chooseValue(screen.getByRole('combobox', { name: 'Project' }), 'nightdokk');
    fireEvent.click(screen.getByRole('button', { name: 'Create note' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('article', { name: 'Retry rules' })).toBeInTheDocument();
    expect(screen.getByText('Nightdokk')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open note in Obsidian' })).toHaveAttribute(
      'href',
      'obsidian://open?vault=Nightdokk-Vault&file=Projects%2FNightdokk%2Fretry-rules.md',
    );
  });

  it('creates a note without a project, which can take runs from any project', () => {
    openDialog();
    enterTitle('Loose idea');
    fireEvent.click(screen.getByRole('button', { name: 'Create note' }));

    expect(screen.getByText('Unassigned')).toBeInTheDocument();
    const runs = openList(screen.getByRole('combobox', { name: 'Run to attach' }));
    expect(runs.getByRole('option', { name: /run-104/ })).toBeInTheDocument();
    expect(runs.getByRole('option', { name: /run-103/ })).toBeInTheDocument();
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

  it('offers only the projects shown by the project filter and preselects a single one', () => {
    fireEvent.click(screen.getByRole('button', { name: 'Show one project' }));
    openDialog();
    expect(screen.getByRole('combobox', { name: 'Project' })).toHaveAttribute('data-value', 'grand-capital');
    const projects = openList(screen.getByRole('combobox', { name: 'Project' }));
    expect(projects.queryByRole('option', { name: 'Nightdokk' })).not.toBeInTheDocument();
    expect(projects.getByRole('option', { name: 'No project' })).toBeInTheDocument();
  });
});
