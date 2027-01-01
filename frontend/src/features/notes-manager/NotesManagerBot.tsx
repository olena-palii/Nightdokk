import { isShownNote, noteDate } from '@/domain/vault';
import { FloatingChat } from '@/ui';
import { useManagerChat } from '@/features/manager-chat/useManagerChat';
import { notesReply } from './notesReplies';
import { NOTES_MANAGER_ROLE } from './role';
import { useNotesStore } from '@/store/notes';

export interface NotesManagerBotProps {
  activeNoteId: string | null;
  defaultOpen?: boolean;
  embedded?: boolean;
}

export function NotesManagerBot({ activeNoteId, defaultOpen = false, embedded = false }: NotesManagerBotProps) {
  const { notes } = useNotesStore();
  const shown = notes.filter((note) => isShownNote(note.path));
  const latest = [...shown].sort((a, b) => (noteDate(b.properties) ?? '').localeCompare(noteDate(a.properties) ?? ''))[0];
  const note = shown.find((item) => item.id === activeNoteId) ?? latest ?? null;
  const chat = useManagerChat(defaultOpen, (prompt) => notesReply(prompt, { note, notes: shown }));

  return (
    <FloatingChat
      {...chat}
      embedded={embedded}
      quickActions={[
        ...chat.quickActions,
        { label: 'Summarize', prompt: 'Summarize this note' },
        { label: 'Suggest links', prompt: 'Suggest links' },
        { label: 'Suggest tags', prompt: 'Suggest tags' },
        { label: 'What can you do?', prompt: 'What can you do?' },
      ]}
      welcome={
        <>
          {NOTES_MANAGER_ROLE.purpose} I suggest; you confirm before I write anything. Type{' '}
          <span className="text-style-code">dictionary: term</span> for a new Dictionary entry.
        </>
      }
      inputPlaceholder={note ? `Ask about ${note.title}…` : 'Ask about your vault…'}
    />
  );
}
