import { managerOfBoard } from '@/domain/managerBoards';
import type { Manager } from '@/domain/managers';
import { useEffect, useMemo } from 'react';
import { useManagerChat } from '@/features/manager-chat/useManagerChat';

import { FloatingChat } from '@/ui';
import { boardChatTitle, boardContext, boardReply, boardThreadKey } from './boardReplies';
import { useProjectsStore } from '@/store/projects';
import { useBoardsStore } from '@/store/boards';
import { useRunsStore } from '@/store/runs';
import { useManagersStore } from '@/store/managers';
import { useChatsStore } from '@/store/chats';

export interface BoardsManagerBotProps {
  activeBoardId: string | null;
  defaultOpen?: boolean;
  embedded?: boolean;
}

function activeOwnerId(managers: readonly Manager[], boardId: string | undefined): string | undefined {
  const owner = managerOfBoard(managers, boardId);
  return owner && !owner.archivedOn ? owner.id : undefined;
}

export function BoardsManagerBot({ activeBoardId, defaultOpen = false, embedded = false }: BoardsManagerBotProps) {
  const { projects, selectedProjectIds, isProjectVisible } = useProjectsStore();
  const { boards, stories, tasks, addTask } = useBoardsStore();
  const { runs } = useRunsStore();
  const { boardChatThreads, unreadBoardChatCounts, markBoardChatRead } = useChatsStore();

  const ctx = useMemo(
    () =>
      boardContext({
        activeBoardId,
        visibleBoards: boards.filter((board) => isProjectVisible(board.projectId)),
        projects,
        selectedProjectIds,
        stories,
        tasks,
        runs,
      }),
    [activeBoardId, boards, isProjectVisible, projects, runs, selectedProjectIds, stories, tasks],
  );

  const { managers, chosen, chooseManager } = useManagersStore();
  const shownBoardId = ctx.board?.id;
  const ownerId = activeOwnerId(managers, shownBoardId);
  useEffect(() => {
    if (shownBoardId && ownerId) chooseManager(ownerId);
  }, [shownBoardId, ownerId, chooseManager]);

  const threadKey = boardThreadKey(ctx);
  const showsNotes = !ownerId || chosen.id === ownerId;
  const boardNotes = showsNotes ? (boardChatThreads[threadKey] ?? []) : [];
  const chat = useManagerChat(defaultOpen, (prompt) => boardReply(prompt, ctx, addTask));
  const { open } = chat;
  const unreadCount = showsNotes ? (unreadBoardChatCounts[threadKey] ?? 0) : 0;

  useEffect(() => {
    if (open && unreadCount > 0) {
      markBoardChatRead(threadKey);
    }
  }, [markBoardChatRead, open, threadKey, unreadCount]);

  const contextTitle = boardChatTitle(ctx);

  return (
    <FloatingChat
      {...chat}
      badgeLabel={`${String(ctx.todo.length)} todo · ${String(ctx.doing.length)} doing`}
      badgeTone="run"
      unreadCount={unreadCount}
      embedded={embedded}
      quickActions={[
        ...chat.quickActions,
        { label: 'Summarize board', prompt: 'Summarize board status' },
        { label: 'Next priority', prompt: 'What should I do next?' },
        { label: 'Blockers', prompt: 'Show board blockers' },
      ]}
      welcome={
        <>
          Hi! I can help manage <strong>{contextTitle}</strong> ({ctx.stories.length} stories, {ctx.tasks.length} tasks). Ask for a summary,
          next priority, or type <span className="text-style-code">add task: ...</span>.
        </>
      }
      messages={[...boardNotes, ...chat.messages]}
      inputPlaceholder={`Ask about ${contextTitle}…`}
    />
  );
}
