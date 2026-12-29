import { useChatsStore } from '@/store/chats';

export const timeNow = () => new Date().toTimeString().slice(0, 5);

export function useChatLog(threadKey: string, buildReply: (prompt: string) => string) {
  const { managerChatThreads, appendManagerChat } = useChatsStore();
  const messages = managerChatThreads[threadKey] ?? [];
  const send = (text: string, files: readonly File[] = []) => {
    const reply = buildReply(text);
    const stamp = String(Date.now());
    const at = timeNow();
    appendManagerChat(threadKey, [
      { id: `u-${stamp}-${String(messages.length)}`, sender: 'user', text, at, files },
      { id: `a-${stamp}-${String(messages.length + 1)}`, sender: 'assistant', text: reply, at },
    ]);
  };
  return { messages, send };
}
