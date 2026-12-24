import { useState } from 'react';
import { NoteActions } from '@/features/obsidian-notes/NoteActions';
import { VaultActions } from '@/features/obsidian-notes/VaultActions';
import { INITIAL_RUNS } from '@/mocks/mockData';
import { PrototypeStoreProvider } from '@/prototype/store';
import type { Run } from '@/domain/types';
import { Panel } from '@/ui';
import { Section } from '@/gallery/chrome';
import { useNotesStore } from '@/store/notes';

function NotePreview({ noteId }: { noteId: string }) {
  const { notes } = useNotesStore();
  const [openedRunId, setOpenedRunId] = useState<string | null>(null);
  const note = notes.find((item) => item.id === noteId);
  if (!note) return null;
  return (
    <Panel padding="md" className="max-w-2xl">
      <p className="text-style-heading">{note.title}</p>
      <NoteActions note={note} onOpenRun={setOpenedRunId} />
      {openedRunId ? <p className="mt-3 text-style-caption">Opened {openedRunId}</p> : null}
    </Panel>
  );
}

function VaultPreview() {
  const [noteId, setNoteId] = useState<string | null>(null);
  return (
    <>
      <VaultActions onCreated={setNoteId} />
      {noteId ? <NotePreview key={noteId} noteId={noteId} /> : null}
    </>
  );
}

const NOTE_DEMOS: readonly { title: string; noteId: string; runs: Run[] }[] = [
  { title: 'Note with runs', noteId: 'note-1', runs: INITIAL_RUNS },
  { title: 'Note without runs', noteId: 'note-2', runs: INITIAL_RUNS },
  {
    title: 'Note with a missing run',
    noteId: 'note-1',
    runs: INITIAL_RUNS.filter((run) => run.id !== 'run-104'),
  },
];

export function ObsidianNotesGalleryPage() {
  return (
    <div className="flex flex-col gap-6">
      <Section title="Vault actions" className="flex-col items-stretch">
        <PrototypeStoreProvider>
          <VaultPreview />
        </PrototypeStoreProvider>
      </Section>
      {NOTE_DEMOS.map(({ title, noteId, runs }) => (
        <Section key={title} title={title} className="flex-col items-stretch">
          <PrototypeStoreProvider initialRuns={runs}>
            <NotePreview noteId={noteId} />
          </PrototypeStoreProvider>
        </Section>
      ))}
    </div>
  );
}
