import { isShownNote, noteDate } from '@/domain/vault';
import { FloatingChat, managerName, ownerOf } from '@/ui';
import { useChatLog } from '@/features/manager-chat/useChatLog';
import { knowledgeReply } from './knowledgeReplies';
import { KNOWLEDGE_MANAGER_ROLE } from './role';
import { useNotesStore } from '@/store/notes';
import { useProjectsStore } from '@/store/projects';

export interface KnowledgeManagerBotProps {
  activeNoteId: string | null;
  defaultOpen?: boolean;
  embedded?: boolean;
}

export function KnowledgeManagerBot({ activeNoteId, defaultOpen = false, embedded = false }: KnowledgeManagerBotProps) {
  const { notes } = useNotesStore();
  const { isProjectVisible } = useProjectsStore();
  const shown = notes.filter((note) => isShownNote(note.path) && isProjectVisible(note.projectId));
  const latest = [...shown].sort((a, b) => (noteDate(b.properties) ?? '').localeCompare(noteDate(a.properties) ?? ''))[0];
  const note = shown.find((item) => item.id === activeNoteId) ?? latest ?? null;
  const { messages, send } = useChatLog('knowledge', (prompt) => knowledgeReply(prompt, { note, notes: shown }));

  return (
    <FloatingChat
      title={managerName('knowledge')}
      subtitle={note ? note.title : `${String(shown.length)} notes`}
      member={ownerOf('knowledge')}
      defaultOpen={defaultOpen}
      embedded={embedded}
      quickActions={[
        { label: 'Summarize', prompt: 'Summarize this note' },
        { label: 'Suggest links', prompt: 'Suggest links' },
        { label: 'Suggest tags', prompt: 'Suggest tags' },
        { label: 'What can you do?', prompt: 'What can you do?' },
      ]}
      welcome={
        <>
          {KNOWLEDGE_MANAGER_ROLE.purpose} I suggest; you confirm before I write anything. Type{' '}
          <span className="text-style-code">dictionary: term</span> for a new Dictionary entry.
        </>
      }
      messages={messages}
      inputLabel={`Ask ${managerName('knowledge')}`}
      inputPlaceholder={note ? `Ask about ${note.title}…` : 'Ask about your vault…'}
      onSend={send}
    />
  );
}
