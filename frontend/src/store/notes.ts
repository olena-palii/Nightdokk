import type { InboxImage, Note } from '@/domain/types';
import { createSlice } from './createSlice';

export interface NotesStore {
  notes: Note[];
  vaultName: string;
  addNote: (input: { title: string; images?: readonly InboxImage[] }) => string;
  setNoteTags: (noteId: string, tags: readonly string[]) => void;
  attachRunToNote: (noteId: string, runId: string) => void;
  detachRunFromNote: (noteId: string, runId: string) => void;
}

export const [useNotesStore, provideNotes] = createSlice<NotesStore>('notes');
