import { useCallback, useMemo, useState } from 'react';
import type { BoardChatMessage } from '@/domain/types';
import type { ChatsStore } from '@/store/chats';
import { WAKES, type Wake } from '@/mocks/wakeUps';
import type { FloatingChatMessage } from '@/ui';

function useBoardChat() {
  const [boardChatThreads] = useState<Record<string, BoardChatMessage[]>>({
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

  const markBoardChatRead = useCallback(
    (threadKey: string) =>
      setUnreadBoardChatCounts((previous) => {
        if (!previous[threadKey]) return previous;
        return { ...previous, [threadKey]: 0 };
      }),
    [],
  );

  return useMemo(
    () => ({ boardChatThreads, unreadBoardChatCounts, markBoardChatRead }),
    [boardChatThreads, unreadBoardChatCounts, markBoardChatRead],
  );
}

const things = (count: number) => (count === 1 ? '1 thing happened' : `${String(count)} things happened`);

const wakeThread = (id: string, wakes: readonly Wake[]): FloatingChatMessage[] =>
  wakes.flatMap(({ at, after, events, reply: [repliedAt, text] }, index) => [
    {
      id: `${id}-woken-${String(index)}`,
      sender: 'system',
      text: [`Woken at ${at}`, after && `after ${after}`, things(events.length)].filter(Boolean).join(' · '),
      events,
    },
    { id: `${id}-reply-${String(index)}`, sender: 'assistant', text, at: repliedAt },
  ]);

const WAKE_THREADS: Readonly<Record<string, readonly FloatingChatMessage[]>> = Object.fromEntries(
  Object.entries(WAKES).map(([id, wakes]) => [id, wakeThread(id, wakes)]),
);

function useManagerChats() {
  const [managerChatThreads, setManagerChatThreads] = useState<Record<string, readonly FloatingChatMessage[]>>(WAKE_THREADS);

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
