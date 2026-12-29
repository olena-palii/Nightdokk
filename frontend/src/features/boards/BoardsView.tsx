import { useState, type ReactNode } from 'react';

import { matchesSearch } from '@/domain/keys';
import { TaskDetailsDialog } from '@/features/task-details/TaskDetailsDialog';
import type { Board, BoardTask, Story } from '@/domain/types';
import { PageHeader } from '@/ui';
import { useBoardLists } from '@/features/board-lists/useBoardLists';
import { TaskCard, type RunFileTarget } from '@/features/task-card/TaskCard';
import { BoardSummary } from '@/features/board-summary/BoardSummary';
import { ActiveBoardTabs, BoardsArchive, NoActiveBoard } from './BoardsNavigation';
import { useBoardCards } from '@/features/board-cards/useBoardCards';
import { BoardGroupingButtons, BoardPlanDialog, BoardTasks, type BoardGrouping } from './BoardParts';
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

function searchTasks(tasks: readonly BoardTask[], storyById: ReadonlyMap<string, Story>, query: string) {
  return tasks.filter((task) => {
    const story = storyById.get(task.storyId);
    return matchesSearch(query, task.key, [task.title]) || (story ? matchesSearch(query, story.key, [story.title]) : false);
  });
}

function useStoryCollapse(boardStories: readonly Story[]) {
  const [collapsedStories, setCollapsedStories] = useState<Record<string, boolean>>({});
  const allCollapsed = boardStories.length > 0 && boardStories.every((story) => Boolean(collapsedStories[story.id]));

  const toggleStory = (storyId: string) => setCollapsedStories((prev) => ({ ...prev, [storyId]: !prev[storyId] }));

  const toggleAllStories = () => {
    const nextCollapsed = !allCollapsed;
    setCollapsedStories(Object.fromEntries(boardStories.map((story) => [story.id, nextCollapsed])));
  };

  return { collapsedStories, allCollapsed, toggleStory, toggleAllStories };
}

export function BoardsView({ back, boardId, taskId, onSelectBoard, onOpenRun }: BoardsViewProps) {
  const { stories, tasks, unarchiveBoard } = useBoardsStore();
  const [planTaskId, setPlanTaskId] = useState<string | null>(null);
  const [detailsTaskId, setDetailsTaskId] = useState<string | null>(null);
  const [groupBy, setGroupBy] = useState<BoardGrouping>('stories');
  const [showArchived, setShowArchived] = useState(false);
  const [taskQuery, setTaskQuery] = useState('');
  const { columnOf, columnDropProps, getCardProps, needsYou, tasksInColumn } = useBoardCards({
    taskId,
    onOpenRun,
    onOpenPlan: setPlanTaskId,
    onOpenDetails: setDetailsTaskId,
  });

  const { displayedBoards, archivedBoards } = useBoardLists();
  const activeBoard = pickActiveBoard(boardId, displayedBoards, archivedBoards);
  const boardStories = stories.filter((story) => story.boardId === activeBoard?.id);
  const { collapsedStories, allCollapsed, toggleStory, toggleAllStories } = useStoryCollapse(boardStories);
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

  const storyById = new Map(boardStories.map((story) => [story.id, story]));
  const boardTasks = tasks.filter((task) => storyById.has(task.storyId));
  const normalizedQuery = taskQuery.trim().toLowerCase();
  const visibleBoardTasks = searchTasks(boardTasks, storyById, taskQuery);

  return (
    <div className="space-y-4">
      {back}
      <PageHeader title="Boards" actions={<BoardGroupingButtons groupBy={groupBy} onChange={setGroupBy} />} />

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
        showCollapseAll={groupBy === 'stories' && boardStories.length > 1}
        allCollapsed={allCollapsed}
        onToggleAllStories={toggleAllStories}
        onRestore={() => unarchiveBoard(activeBoard.id)}
      />

      <BoardTasks
        board={activeBoard}
        groupBy={groupBy}
        stories={boardStories}
        storyById={storyById}
        tasks={boardTasks}
        visibleTasks={visibleBoardTasks}
        filtering={Boolean(normalizedQuery)}
        collapsedStories={collapsedStories}
        onToggleStory={toggleStory}
        needsYou={needsYou}
        columnOf={columnOf}
        tasksInColumn={tasksInColumn}
        columnDropProps={columnDropProps}
        renderCard={(task, storyTitle) => <TaskCard key={task.id} storyTitle={storyTitle} {...getCardProps(task)} />}
      />

      <BoardPlanDialog planTaskId={planTaskId} onClose={() => setPlanTaskId(null)} />
      {detailsTaskId ? <TaskDetailsDialog taskId={detailsTaskId} onClose={() => setDetailsTaskId(null)} /> : null}
    </div>
  );
}
