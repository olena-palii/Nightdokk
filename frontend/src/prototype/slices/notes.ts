import { useCallback, useMemo, useState } from 'react';
import { INITIAL_NOTES, VAULT_NAME } from '@/mocks/mockData';
import type { NotesStore } from '@/store/notes';
import { updateById, addToListOf, removeFromListOf } from '@/domain/lists';
import { TODAY } from '@/domain/today';
import type { Note, InboxImage } from '@/domain/types';
import { uniqueNotePath } from '@/prototype/runHelpers';
import type { Setter } from './setter';

const OWN_NOTES_FOLDER = 'Notes';

function useNoteActions(setNotes: Setter<Note[]>) {
  const addNote = useCallback(
    ({ title, images = [] }: { title: string; images?: readonly InboxImage[] }): string => {
      const id = `note-${String(Date.now())}`;
      const slug = title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
      setNotes((previous) => [
        {
          id,
          path: uniqueNotePath(previous, OWN_NOTES_FOLDER, slug || id),
          title,
          properties: { tags: [], created: TODAY },
          body: [`# ${title}`, ...images.map((image) => `![[attachments/${image.name}]]`)].join('\n\n'),
          ...(images.length > 0 ? { images } : {}),
          runIds: [],
        },
        ...previous,
      ]);
      return id;
    },
    [setNotes],
  );

  const setNoteTags = useCallback(
    (noteId: string, tags: readonly string[]) =>
      setNotes((previous) => updateById(previous, noteId, (note) => ({ ...note, properties: { ...note.properties, tags } }))),
    [setNotes],
  );

  const attachRunToNote = useCallback(
    (noteId: string, runId: string) => setNotes((previous) => addToListOf(previous, noteId, 'runIds', runId)),
    [setNotes],
  );

  const detachRunFromNote = useCallback(
    (noteId: string, runId: string) => setNotes((previous) => removeFromListOf(previous, noteId, 'runIds', runId)),
    [setNotes],
  );

  return useMemo(
    () => ({ addNote, setNoteTags, attachRunToNote, detachRunFromNote }),
    [addNote, setNoteTags, attachRunToNote, detachRunFromNote],
  );
}

export function useMockNotes() {
  const [notes, setNotes] = useState<Note[]>(INITIAL_NOTES);
  const actions = useNoteActions(setNotes);
  const store = useMemo<NotesStore>(() => ({ notes, vaultName: VAULT_NAME, ...actions }), [notes, actions]);
  return { store };
}
