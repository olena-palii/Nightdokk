import { useCallback, useMemo, useState } from 'react';
import { INITIAL_NOTES, VAULT_NAME } from '@/mocks/mockData';
import type { NotesStore } from '@/store/notes';
import { updateById, addToListOf, removeFromListOf } from '@/domain/lists';
import { TODAY } from '@/domain/today';
import type { KnowledgeNote, PrototypeProject, InboxImage } from '@/domain/types';
import { uniqueNotePath } from '@/prototype/runHelpers';
import type { Setter } from './setter';

function useNoteActions(projects: readonly PrototypeProject[], setNotes: Setter<KnowledgeNote[]>) {
  const addNote = useCallback(
    ({ title, projectId, images = [] }: { title: string; projectId: string | null; images?: readonly InboxImage[] }): string => {
      const id = `note-${String(Date.now())}`;
      const project = projects.find((item) => item.id === projectId);
      const slug = title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
      const folder = project ? project.vaultFolder : 'Inbox';
      setNotes((previous) => [
        {
          id,
          path: uniqueNotePath(previous, folder, slug || id),
          title,
          projectId,
          properties: { tags: [], created: TODAY },
          body: [`# ${title}`, ...images.map((image) => `![[attachments/${image.name}]]`)].join('\n\n'),
          ...(images.length > 0 ? { images } : {}),
          runIds: [],
        },
        ...previous,
      ]);
      return id;
    },
    [projects, setNotes],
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

export function useMockNotes(projects: readonly PrototypeProject[]) {
  const [notes, setNotes] = useState<KnowledgeNote[]>(INITIAL_NOTES);
  const actions = useNoteActions(projects, setNotes);
  const store = useMemo<NotesStore>(() => ({ notes, vaultName: VAULT_NAME, ...actions }), [notes, actions]);
  return { store };
}
