import type { Board, Story } from '@/domain/types';
import { EmptyState, PageHeader, Panel } from '@/ui';
import { BoardTabsBar } from '@/features/board-tabs/BoardTabsBar';
import { useBoardLists } from '@/features/board-lists/useBoardLists';
import { ArchivedBoardsPanel } from '@/features/archived-boards/ArchivedBoardsPanel';
import { getBoardNotificationCounts } from '@/features/board-tabs/boardNotifications';
import { useBoardsStore } from '@/store/boards';
import { useRunsStore } from '@/store/runs';
import { useChatsStore } from '@/store/chats';

function countStoriesByBoard(stories: readonly Story[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const story of stories) {
    counts.set(story.boardId, (counts.get(story.boardId) ?? 0) + 1);
  }
  return counts;
}

export function BoardsArchive({ onSelectBoard, onClose }: { onSelectBoard: (id: string) => void; onClose: () => void }) {
  const { stories, unarchiveBoard } = useBoardsStore();
  const { archivedBoards } = useBoardLists();
  return (
    <ArchivedBoardsPanel
      boards={archivedBoards}
      storiesCountByBoard={countStoriesByBoard(stories)}
      onView={(id) => onSelectBoard(id)}
      onRestore={(id) => {
        unarchiveBoard(id);
        onSelectBoard(id);
      }}
      onClose={onClose}
    />
  );
}

export function NoActiveBoard({
  showArchived,
  onToggleArchived,
  onCloseArchived,
  onSelectBoard,
}: {
  showArchived: boolean;
  onToggleArchived: () => void;
  onCloseArchived: () => void;
  onSelectBoard: (id: string) => void;
}) {
  const { addBoard } = useBoardsStore();
  const { visibleBoards, archivedBoards } = useBoardLists();
  return (
    <div className="space-y-4">
      <PageHeader title="Boards" subtitle="Stories and tasks for you and your agents" />
      {archivedBoards.length > 0 ? (
        <>
          <BoardTabsBar
            boards={[]}
            activeBoardId={null}
            archivedCount={archivedBoards.length}
            showArchived={showArchived}
            canArchiveActive={false}
            notifications={{}}
            onSelect={onSelectBoard}
            onAdd={(name) => {
              const fallbackProjectId = archivedBoards[0]?.projectId ?? 'nightdokk';
              const newId = addBoard(fallbackProjectId, name);
              onSelectBoard(newId);
            }}
            onArchiveActive={() => undefined}
            onToggleArchived={onToggleArchived}
          />
          {showArchived ? <BoardsArchive onSelectBoard={onSelectBoard} onClose={onCloseArchived} /> : null}
        </>
      ) : null}
      <Panel>
        <EmptyState>
          {visibleBoards.length === 0
            ? 'No boards match the active project filter.'
            : 'All boards are archived. Open Archived boards in the board menu to restore one.'}
        </EmptyState>
      </Panel>
    </div>
  );
}

export function ActiveBoardTabs({
  activeBoard,
  showArchived,
  onToggleArchived,
  onSelectBoard,
}: {
  activeBoard: Board;
  showArchived: boolean;
  onToggleArchived: () => void;
  onSelectBoard: (id: string) => void;
}) {
  const { tickets, addBoard, archiveBoard } = useBoardsStore();
  const { runs } = useRunsStore();
  const { unreadBoardChatCounts } = useChatsStore();
  const { displayedBoards, archivedBoards } = useBoardLists();
  const notificationsByBoardId = Object.fromEntries(
    displayedBoards.map((board) => [
      board.id,
      getBoardNotificationCounts({ boardId: board.id, tasks: tickets, runs, unreadBoardChatCounts }),
    ]),
  );

  return (
    <BoardTabsBar
      boards={displayedBoards}
      activeBoardId={activeBoard.id}
      archivedCount={archivedBoards.length}
      showArchived={showArchived}
      canArchiveActive={!activeBoard.archived}
      notifications={notificationsByBoardId}
      onSelect={onSelectBoard}
      onAdd={(name) => {
        const newId = addBoard(activeBoard.projectId, name);
        onSelectBoard(newId);
      }}
      onArchiveActive={() => {
        const nextBoard = displayedBoards.find((board) => board.id !== activeBoard.id);
        archiveBoard(activeBoard.id);
        if (nextBoard) {
          onSelectBoard(nextBoard.id);
        }
      }}
      onToggleArchived={onToggleArchived}
    />
  );
}
