import { useState, type ReactNode } from 'react';

import { matchesSearch } from '@/domain/keys';
import { TaskDetailsDialog } from '@/features/task-details/TaskDetailsDialog';
import type { Board, BoardTask, Story } from '@/domain/types';
import { PageHeader } from '@/ui';
import { useBoardLists } from '@/features/board-lists/useBoardLists';
import type { RunFileTarget } from '@/features/task-card/TaskCard';
import { BoardSummary } from '@/features/board-summary/BoardSummary';
import { ActiveBoardTabs, BoardsArchive, NoActiveBoard } from './BoardsNavigation';
import { useBoardCards } from '@/features/board-cards/useBoardCards';
import { storyLaneIds } from '@/features/board-layouts/StoryGrid';
import { priorityLaneIds } from '@/features/board-priorities/PriorityGrid';
import { BoardViewButtons, type BoardView } from '@/features/board-views/BoardViewButtons';
import { BoardTasks } from './BoardParts';
import { useBoardsStore } from '@/store/boards';

export interface BoardsViewProps {
  back?: ReactNode;
  boardId: string | null;
  taskId?: string;
  onSelectBoard: (id: string) => void;
  onOpenRun: (runId: string, target?: RunFileTarget) => void;
}

function pickActiveBoard(boardId: string | null, displayed: Board[], archived: Board[]): Board | null {
  return archived.find((board) => board.id === boardId) ?? displayed.find((board) => board.id === boardId) ?? displayed[0] ?? null;
}

function searchTasks(tasks: readonly BoardTask[], storyById: ReadonlyMap<string | null, Story>, query: string) {
  return tasks.filter((task) => {
    const story = storyById.get(task.storyId);
    return matchesSearch(query, task.key, [task.title]) || (story ? matchesSearch(query, story.key, [story.title]) : false);
  });
}

function useLaneCollapse(laneIds: readonly string[]) {
  const [collapsedLanes, setCollapsedLanes] = useState<Record<string, boolean>>({});
  const allCollapsed = laneIds.length > 0 && laneIds.every((id) => Boolean(collapsedLanes[id]));

  const toggleLane = (id: string) => setCollapsedLanes((prev) => ({ ...prev, [id]: !prev[id] }));

  const toggleAllLanes = () => {
    setCollapsedLanes((prev) => ({ ...prev, ...Object.fromEntries(laneIds.map((id) => [id, !allCollapsed])) }));
  };

  return { collapsedLanes, allCollapsed, toggleLane, toggleAllLanes };
}

function laneIdsOf(view: BoardView, stories: readonly Story[], tasks: readonly BoardTask[]): string[] {
  if (view === 'story') return storyLaneIds(stories, tasks);
  return view === 'priority' ? priorityLaneIds(tasks) : [];
}

export function BoardsView({ back, boardId, taskId, onSelectBoard, onOpenRun }: BoardsViewProps) {
  const { stories, tasks, unarchiveBoard } = useBoardsStore();
  const [detailsTaskId, setDetailsTaskId] = useState<string | null>(null);
  const [view, setView] = useState<BoardView>('story');
  const [showArchived, setShowArchived] = useState(false);
  const [taskQuery, setTaskQuery] = useState('');
  const { columnOf, columnDropProps, getCardProps, needsYou, tasksInColumn } = useBoardCards({
    taskId,
    onOpenRun,
    onOpenDetails: setDetailsTaskId,
  });

  const { displayedBoards, archivedBoards } = useBoardLists();
  const activeBoard = pickActiveBoard(boardId, displayedBoards, archivedBoards);
  const boardStories = stories.filter((story) => story.boardId === activeBoard?.id);
  const storyById = new Map<string | null, Story>(boardStories.map((story) => [story.id, story]));
  const boardTasks = tasks.filter((task) => task.boardId === activeBoard?.id);
  const laneIds = laneIdsOf(view, boardStories, boardTasks);
  const { collapsedLanes, allCollapsed, toggleLane, toggleAllLanes } = useLaneCollapse(laneIds);
  const toggleArchived = () => setShowArchived((prev) => !prev);
  const closeArchived = () => setShowArchived(false);

  if (!activeBoard) {
    return (
      <NoActiveBoard
        showArchived={showArchived}
        onToggleArchived={toggleArchived}
        onCloseArchived={closeArchived}
        onSelectBoard={onSelectBoard}
      />
    );
  }

  const normalizedQuery = taskQuery.trim().toLowerCase();
  const visibleBoardTasks = searchTasks(boardTasks, storyById, taskQuery);

  return (
    <div className="space-y-4">
      {back}
      <PageHeader title="Boards" actions={<BoardViewButtons view={view} onChange={setView} />} />

      <ActiveBoardTabs
        activeBoard={activeBoard}
        showArchived={showArchived}
        onToggleArchived={toggleArchived}
        onSelectBoard={onSelectBoard}
      />

      {showArchived ? <BoardsArchive onSelectBoard={onSelectBoard} onClose={closeArchived} /> : null}

      <BoardSummary
        board={activeBoard}
        tasks={boardTasks}
        columnOf={columnOf}
        taskQuery={taskQuery}
        onTaskQueryChange={setTaskQuery}
        showCollapseAll={laneIds.length > 1}
        allCollapsed={allCollapsed}
        onToggleAll={toggleAllLanes}
        onRestore={() => unarchiveBoard(activeBoard.id)}
      />

      <BoardTasks
        board={activeBoard}
        view={view}
        stories={boardStories}
        storyById={storyById}
        tasks={boardTasks}
        visibleTasks={visibleBoardTasks}
        filtering={Boolean(normalizedQuery)}
        collapsedLanes={collapsedLanes}
        onToggleLane={toggleLane}
        needsYou={needsYou}
        columnOf={columnOf}
        tasksInColumn={tasksInColumn}
        columnDropProps={columnDropProps}
        getCardProps={getCardProps}
      />

      {detailsTaskId ? <TaskDetailsDialog taskId={detailsTaskId} onClose={() => setDetailsTaskId(null)} /> : null}
    </div>
  );
}
