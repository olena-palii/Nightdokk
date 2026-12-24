import { useEffect, useMemo, useState } from 'react';

import { FloatingChat, managerName, ownerOf } from '@/ui';
import { boardChatTitle, boardContext, boardReply, boardThreadKey } from './boardReplies';
import { useProjectsStore } from '@/store/projects';
import { useBoardsStore } from '@/store/boards';
import { useRunsStore } from '@/store/runs';
import { useChatsStore } from '@/store/chats';

export interface BoardsManagerBotProps {
  activeBoardId: string | null;
  defaultOpen?: boolean;
  embedded?: boolean;
}

export function BoardsManagerBot({ activeBoardId, defaultOpen = false, embedded = false }: BoardsManagerBotProps) {
  const { projects, selectedProjectIds, isProjectVisible } = useProjectsStore();
  const { boards, stories, tasks, addTask } = useBoardsStore();
  const { runs } = useRunsStore();
  const { boardChatThreads, unreadBoardChatCounts, appendBoardChat, markBoardChatRead } = useChatsStore();
  const [open, setOpen] = useState(defaultOpen);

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

  const threadKey = boardThreadKey(ctx);
  const messages = boardChatThreads[threadKey] ?? [];
  const unreadCount = unreadBoardChatCounts[threadKey] ?? 0;

  useEffect(() => {
    if (open && unreadCount > 0) {
      markBoardChatRead(threadKey);
    }
  }, [markBoardChatRead, open, threadKey, unreadCount]);

  const contextTitle = boardChatTitle(ctx);

  return (
    <FloatingChat
      title={managerName('boards')}
      subtitle={contextTitle}
      member={ownerOf('boards')}
      badgeLabel={`${String(ctx.todo.length)} todo · ${String(ctx.doing.length)} doing`}
      badgeTone="run"
      unreadCount={unreadCount}
      open={open}
      onOpenChange={setOpen}
      embedded={embedded}
      quickActions={[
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
      messages={messages}
      inputLabel={`Ask ${managerName('boards')}`}
      inputPlaceholder={`Ask about ${contextTitle}…`}
      onSend={(text) => {
        const reply = boardReply(text, ctx, addTask);
        appendBoardChat(threadKey, text, reply);
      }}
    />
  );
}
