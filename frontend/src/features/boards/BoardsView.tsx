import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';

import { matchesSearch } from '@/domain/keys';
import { TaskDetails } from '@/features/task-details/TaskDetails';
import type { Board, BoardTask, Story } from '@/domain/types';
import { CoverPane, PageHeader, SPLIT_ROOM, SaveNoticeProvider, coveredList, cx, uncoveredWidth, useMediaQuery, usePaneWidth } from '@/ui';
import { useBoardLists } from '@/features/board-lists/useBoardLists';
import type { RunFileTarget } from '@/features/task-card/TaskCard';
import { BoardSummary } from '@/features/board-summary/BoardSummary';
import { ActiveBoardTabs, BoardsArchive, NoActiveBoard } from './BoardsNavigation';
import { useBoardCards } from '@/features/board-cards/useBoardCards';
import { storyLaneIds } from '@/features/board-layouts/StoryGrid';
import { priorityLaneIds } from '@/features/board-priorities/PriorityGrid';
import { BoardViewButtons, type BoardView } from '@/features/board-views/BoardViewButtons';
import { BoardTasks, TicketFacts } from './BoardParts';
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
    const story = storyById.get(task.parentId);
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

function useOpenTask(boardId: string | undefined) {
  const [opened, setOpened] = useState<{ taskId: string; boardId: string | undefined } | null>(null);
  if (opened && opened.boardId !== boardId) setOpened(null);
  const taskId = opened?.boardId === boardId ? (opened?.taskId ?? null) : null;
  const page = useRef<HTMLDivElement>(null);
  const listTop = useRef(0);
  const besideBoard = useMediaQuery(SPLIT_ROOM);
  const isOpen = taskId !== null;
  const before = useRef({ isOpen, boardId });

  const open = (id: string) => {
    if (!isOpen) listTop.current = page.current?.closest('.workspace-scroll')?.scrollTop ?? 0;
    setOpened({ taskId: id, boardId });
  };

  useLayoutEffect(() => {
    const scroller = page.current?.closest('.workspace-scroll');
    const closed = before.current.isOpen && !isOpen && before.current.boardId === boardId;
    before.current = { isOpen, boardId };
    if (!scroller || besideBoard) return;
    if (isOpen) scroller.scrollTop = 0;
    else if (closed) scroller.scrollTop = listTop.current;
  }, [besideBoard, boardId, isOpen, taskId]);

  return { taskId, page, open, close: () => setOpened(null) };
}

function laneIdsOf(view: BoardView, stories: readonly Story[], tasks: readonly BoardTask[]): string[] {
  if (view === 'story') return storyLaneIds(stories, tasks);
  return view === 'priority' ? priorityLaneIds(tasks) : [];
}

export function BoardsView(props: BoardsViewProps) {
  return (
    <SaveNoticeProvider>
      <OpenBoards {...props} />
    </SaveNoticeProvider>
  );
}

function OpenBoards({ back, boardId, taskId, onSelectBoard, onOpenRun }: BoardsViewProps) {
  const { stories, tasks, unarchiveBoard } = useBoardsStore();
  const { displayedBoards, archivedBoards } = useBoardLists();
  const activeBoard = pickActiveBoard(boardId, displayedBoards, archivedBoards);
  const openTask = useOpenTask(activeBoard?.id);
  const width = usePaneWidth('nightdokk:task-details-width');
  const [view, setView] = useState<BoardView>('story');
  const [showArchived, setShowArchived] = useState(false);
  const [taskQuery, setTaskQuery] = useState('');
  const { columnOf, columnDropProps, getCardProps, tasksInColumn } = useBoardCards({
    taskId,
    onOpenRun,
    onOpenDetails: openTask.open,
  });

  const boardStories = stories.filter((story) => story.boardId === activeBoard?.id);
  const storyById = new Map<string | null, Story>(boardStories.map((story) => [story.id, story]));
  const boardTasks = tasks.filter((task) => task.boardId === activeBoard?.id);
  const openTicket = [...tasks, ...stories].find(({ id }) => id === openTask.taskId);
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
    <div ref={openTask.page} style={width.style} className="grid grid-cols-1 grid-rows-1">
      <PageHeader title="Boards" actions={<BoardViewButtons view={view} onChange={setView} />} />
      <div className={cx('isolate min-w-0 space-y-4', openTicket && cx('no-split:hidden', coveredList))}>
        <div className={cx('space-y-4', openTicket && uncoveredWidth)}>
          {back}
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
        </div>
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
          columnOf={columnOf}
          tasksInColumn={tasksInColumn}
          columnDropProps={columnDropProps}
          getCardProps={getCardProps}
          onOpenStory={openTask.open}
        />
      </div>
      {openTicket ? (
        <CoverPane
          label="Resize task details"
          width={width}
          className="split:sticky split:top-0 split:-mb-24 split:h-[calc(100cqh-var(--space-3))] split:self-start">
          <TaskDetails
            key={openTicket.id}
            ticket={openTicket}
            facts={<TicketFacts ticket={openTicket} getCardProps={getCardProps} columnOf={columnOf} />}
            onOpenTicket={openTask.open}
            onClose={openTask.close}
          />
        </CoverPane>
      ) : null}
    </div>
  );
}
