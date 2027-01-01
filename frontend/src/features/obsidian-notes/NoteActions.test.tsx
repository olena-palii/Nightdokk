import { chooseValue, openList } from '@/test/select';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { INITIAL_RUNS } from '@/mocks/mockData';
import { PrototypeStoreProvider } from '@/prototype/store';
import type { Run } from '@/domain/types';
import { NoteActions } from './NoteActions';
import { useNotesStore } from '@/store/notes';

const WITH_RUN = 'note-7';
const WITHOUT_RUNS = 'note-5';
const RUN_TITLE = 'Refactor prototype into feature-flagged modules';

function StoredNote({ noteId, onOpenRun }: { noteId: string; onOpenRun: (id: string) => void }) {
  const note = useNotesStore().notes.find((item) => item.id === noteId);
  return note ? <NoteActions note={note} onOpenRun={onOpenRun} /> : null;
}

function renderNote(noteId: string, initialRuns: Run[] = INITIAL_RUNS) {
  const onOpenRun = vi.fn();
  render(
    <PrototypeStoreProvider initialRuns={initialRuns}>
      <StoredNote noteId={noteId} onOpenRun={onOpenRun} />
    </PrototypeStoreProvider>,
  );
  return { onOpenRun };
}

describe('NoteActions', () => {
  it("links to the note's file in the vault", () => {
    renderNote(WITH_RUN);
    expect(screen.getByRole('link', { name: 'Open note in Obsidian' })).toHaveAttribute(
      'href',
      'obsidian://open?vault=Nightdokk-Vault&file=Notes%2Freviewing-agent-prs.md',
    );
  });

  it('opens an attached run', () => {
    const { onOpenRun } = renderNote(WITH_RUN);
    fireEvent.click(screen.getByRole('button', { name: RUN_TITLE }));
    expect(onOpenRun).toHaveBeenCalledWith('run-104');
  });

  it('shows the current status of an attached run', () => {
    const runs = INITIAL_RUNS.map((run): Run => (run.id === 'run-104' ? { ...run, status: { state: 'failed' } } : run));
    renderNote(WITH_RUN, runs);
    const list = screen.getByRole('list', { name: 'Attached runs' });
    expect(within(list).getByText('Failed')).toBeInTheDocument();
  });

  it('offers the runs of every project, then attaches and detaches one', () => {
    renderNote(WITHOUT_RUNS);
    expect(screen.getByText('No runs attached yet.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Attach run' })).toBeDisabled();

    const picker = screen.getByRole('combobox', { name: 'Run to attach' });
    expect(openList(picker).getByRole('option', { name: /run-104/ })).toBeInTheDocument();
    expect(openList(picker).getByRole('option', { name: /run-103/ })).toBeInTheDocument();
    fireEvent.keyDown(picker, { key: 'Escape' });

    chooseValue(picker, 'run-103');
    fireEvent.click(screen.getByRole('button', { name: 'Attach run' }));
    expect(within(screen.getByRole('list', { name: 'Attached runs' })).getByText('run-103')).toBeInTheDocument();
    expect(
      openList(screen.getByRole('combobox', { name: 'Run to attach' })).queryByRole('option', { name: /run-103/ }),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Detach run-103' }));
    expect(screen.getByText('No runs attached yet.')).toBeInTheDocument();
    expect(openList(screen.getByRole('combobox', { name: 'Run to attach' })).getByRole('option', { name: /run-103/ })).toBeInTheDocument();
  });

  it('says when an attached run is gone and still lets you detach it', () => {
    renderNote(WITH_RUN, []);
    expect(screen.getByText('This run no longer exists.')).toBeInTheDocument();
    expect(screen.getByText('There are no other runs to attach.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Detach run-104' }));
    expect(screen.getByText('No runs attached yet.')).toBeInTheDocument();
  });
});
