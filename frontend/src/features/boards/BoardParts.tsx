import type { ReactNode } from 'react';
import { isTask } from '@/domain/tickets';
import type { Board, BoardTask, Story } from '@/domain/types';
import { EmptyState, Panel } from '@/ui';
import type { useBoardCards } from '@/features/board-cards/useBoardCards';
import { FlatColumns } from '@/features/board-layouts/FlatColumns';
import { StoryGrid } from '@/features/board-layouts/StoryGrid';
import type { LanesProps } from '@/features/board-layouts/layout';
import { BoardList } from '@/features/board-list/BoardList';
import { PriorityGrid } from '@/features/board-priorities/PriorityGrid';
import { BoardTimeline } from '@/features/board-timeline/BoardTimeline';
import type { BoardView } from '@/features/board-views/BoardViewButtons';
import { TaskCard, TaskOwner } from '@/features/task-card/TaskCard';
import { PriorityPicker } from '@/features/task-priority/PriorityPicker';
import { StatusPicker } from '@/features/task-status/StatusPicker';
import { StoryProgress } from '@/features/ticket-type/StoryProgress';

export interface BoardTasksProps extends Omit<LanesProps, 'renderCard'> {
  board: Board;
  view: BoardView;
  stories: readonly Story[];
  storyById: ReadonlyMap<string | null, Story>;
  getCardProps: ReturnType<typeof useBoardCards>['getCardProps'];
  onOpenStory: (storyId: string) => void;
}

export function BoardTasks({ board, view, stories, storyById, getCardProps, onOpenStory, ...props }: BoardTasksProps) {
  if (stories.length + props.tasks.length === 0) {
    return (
      <Panel>
        <EmptyState>No tasks on this board yet.</EmptyState>
      </Panel>
    );
  }
  if (props.filtering && props.visibleTasks.length === 0) {
    return (
      <Panel>
        <EmptyState>No tasks match this filter. Try a key, such as {props.tasks[0]?.key ?? board.key}, or a title.</EmptyState>
      </Panel>
    );
  }
  const renderCard = (task: BoardTask, storyTitle?: string) => <TaskCard key={task.id} storyTitle={storyTitle} {...getCardProps(task)} />;
  const { visibleTasks, tasksInColumn, columnDropProps } = props;
  const views: Record<BoardView, () => ReactNode> = {
    story: () => <StoryGrid stories={stories} onOpenStory={onOpenStory} renderCard={renderCard} {...props} />,
    priority: () => <PriorityGrid storyById={storyById} renderCard={renderCard} {...props} />,
    status: () => <FlatColumns {...{ visibleTasks, storyById, tasksInColumn, columnDropProps, renderCard }} />,
    list: () => <BoardList {...{ visibleTasks, storyById, tasksInColumn, getCardProps }} />,
    timeline: () => <BoardTimeline items={visibleTasks.map(getCardProps)} columnOf={props.columnOf} />,
  };
  return views[view]();
}

export function TicketFacts({
  ticket,
  getCardProps,
  columnOf,
}: Pick<BoardTasksProps, 'getCardProps' | 'columnOf'> & { ticket: BoardTask }) {
  const card = getCardProps(ticket);
  if (!isTask(ticket)) {
    return (
      <>
        <StatusPicker {...card} taskTitle={ticket.title} />
        <StoryProgress story={ticket} columnOf={columnOf} />
      </>
    );
  }
  return (
    <>
      <StatusPicker {...card} taskTitle={ticket.title} />
      <PriorityPicker priority={ticket.priority} taskTitle={ticket.title} onChange={card.onPriorityChange} />
      <TaskOwner {...card} />
    </>
  );
}
