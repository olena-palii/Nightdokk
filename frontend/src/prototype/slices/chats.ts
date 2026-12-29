import { useCallback, useMemo, useState } from 'react';
import type { BoardChatMessage } from '@/domain/types';
import type { ChatsStore } from '@/store/chats';
import type { FloatingChatMessage } from '@/ui';

function useBoardChat() {
  const [boardChatThreads, setBoardChatThreads] = useState<Record<string, BoardChatMessage[]>>({
    'brd-3': [
      {
        id: 'm-init-brd-3',
        sender: 'assistant',
        text: 'Release v0.2 has one story, and its tasks wait for each other. Ask me for blockers or type add task: <title> when ready.',
      },
    ],
    'brd-2': [
      {
        id: 'm-init-brd-2',
        sender: 'assistant',
        text: 'Statement Importer has 1 task awaiting PR #218 review (run-103).',
      },
    ],
  });
  const [unreadBoardChatCounts, setUnreadBoardChatCounts] = useState<Record<string, number>>({
    'brd-3': 1,
    'brd-2': 1,
  });

  const appendBoardChat = useCallback((threadKey: string, userText: string, assistantText: string) => {
    const stamp = String(Date.now());
    setBoardChatThreads((previous) => {
      const current = previous[threadKey] ?? [];
      return {
        ...previous,
        [threadKey]: [
          ...current,
          { id: `u-${stamp}-${String(current.length)}`, sender: 'user', text: userText },
          { id: `a-${stamp}-${String(current.length + 1)}`, sender: 'assistant', text: assistantText },
        ],
      };
    });
  }, []);

  const markBoardChatRead = useCallback(
    (threadKey: string) =>
      setUnreadBoardChatCounts((previous) => {
        if (!previous[threadKey]) return previous;
        return { ...previous, [threadKey]: 0 };
      }),
    [],
  );

  return useMemo(
    () => ({ boardChatThreads, unreadBoardChatCounts, appendBoardChat, markBoardChatRead }),
    [boardChatThreads, unreadBoardChatCounts, appendBoardChat, markBoardChatRead],
  );
}

function useManagerChats() {
  const [managerChatThreads, setManagerChatThreads] = useState<Record<string, readonly FloatingChatMessage[]>>({});

  const appendManagerChat = useCallback(
    (threadKey: string, messages: readonly FloatingChatMessage[]) =>
      setManagerChatThreads((previous) => ({
        ...previous,
        [threadKey]: [...(previous[threadKey] ?? []), ...messages],
      })),
    [],
  );

  return useMemo(() => ({ managerChatThreads, appendManagerChat }), [managerChatThreads, appendManagerChat]);
}

export function useMockChats() {
  const board = useBoardChat();
  const manager = useManagerChats();
  const store = useMemo<ChatsStore>(() => ({ ...board, ...manager }), [board, manager]);
  return { store };
}
