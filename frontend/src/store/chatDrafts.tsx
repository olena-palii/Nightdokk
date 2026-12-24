import { createContext, useContext, useState, type ReactNode } from 'react';

interface ChatDraft {
  draft: string;
  files: File[];
  answer: string;
  correction: boolean;
}

const emptyDraft: ChatDraft = { draft: '', files: [], answer: '', correction: false };
const ChatDraftContext = createContext<{
  drafts: Record<string, ChatDraft>;
  update: (runId: string, patch: Partial<ChatDraft>) => void;
} | null>(null);

export function ChatDraftProvider({ children }: { children: ReactNode }) {
  const [drafts, setDrafts] = useState<Record<string, ChatDraft>>({});
  function update(runId: string, patch: Partial<ChatDraft>) {
    setDrafts((previous) => ({
      ...previous,
      [runId]: { ...(previous[runId] ?? emptyDraft), ...patch },
    }));
  }
  return <ChatDraftContext.Provider value={{ drafts, update }}>{children}</ChatDraftContext.Provider>;
}

export function useChatDraft(runId: string) {
  const context = useContext(ChatDraftContext);
  if (!context) throw new Error('Chat drafts require ChatDraftProvider');
  return {
    ...(context.drafts[runId] ?? emptyDraft),
    update: (patch: Partial<ChatDraft>) => context.update(runId, patch),
  };
}
