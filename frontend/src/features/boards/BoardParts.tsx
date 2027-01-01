import type { ReactNode } from 'react';
import type { Board, BoardColumn, BoardTask, Story, Ticket } from '@/domain/types';
import { EmptyState, Panel } from '@/ui';
import type { useBoardCards } from '@/features/board-cards/useBoardCards';
import { FlatColumns } from '@/features/board-layouts/FlatColumns';
import { doneLongAgo } from '@/features/board-layouts/olderDone';
import { StoryGrid } from '@/features/board-layouts/StoryGrid';
import type { LanesProps, ParentOf } from '@/features/board-layouts/layout';
import { BoardList } from '@/features/board-list/BoardList';
import { BlocksGrid } from '@/features/board-blocks/BlocksGrid';
import { PriorityGrid } from '@/features/board-priorities/PriorityGrid';
import { BoardTimeline } from '@/features/board-timeline/BoardTimeline';
import type { BoardView } from '@/features/board-views/BoardViewButtons';
import { TaskCard, TaskOwner } from '@/features/task-card/TaskCard';
import { PriorityPicker } from '@/features/task-priority/PriorityPicker';
import { StatusReason } from '@/features/status-reason/StatusReason';
import { StatusPicker } from '@/features/task-status/StatusPicker';

export interface BoardTasksProps extends Omit<LanesProps, 'renderCard'> {
  board: Board;
  view: BoardView;
  stories: readonly Story[];
  parentOf: ParentOf;
  laneOf: ParentOf;
  getCardProps: ReturnType<typeof useBoardCards>['getCardProps'];
  onOpenStory: (storyId: string) => void;
}

const isPlanned = ({ hasParts, column }: { hasParts: boolean; column: BoardColumn }) =>
  !hasParts || column === 'review' || column === 'done';

export function BoardTasks({ board, view, stories, parentOf, laneOf, getCardProps, onOpenStory, ...props }: BoardTasksProps) {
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
  const renderCard = (task: BoardTask, parent?: Ticket) => <TaskCard key={task.id} parent={parent} {...getCardProps(task)} />;
  const { visibleTasks, tasksInColumn, columnDropProps } = props;
  const columns = () => (
    <FlatColumns
      key={board.id}
      {...{ visibleTasks, parentOf, tasksInColumn, columnDropProps, renderCard }}
      isOlder={board.small && !props.filtering ? doneLongAgo : undefined}
    />
  );
  const views: Record<BoardView, () => ReactNode> = {
    story: () =>
      board.small && stories.length === 0 ? (
        columns()
      ) : (
        <StoryGrid stories={stories} parentOf={parentOf} laneOf={laneOf} onOpenStory={onOpenStory} renderCard={renderCard} {...props} />
      ),
    priority: () => <PriorityGrid parentOf={parentOf} renderCard={renderCard} {...props} />,
    blocks: () => <BlocksGrid parentOf={parentOf} renderCard={renderCard} {...props} />,
    status: columns,
    list: () => <BoardList {...{ visibleTasks, parentOf, tasksInColumn, getCardProps }} />,
    timeline: () => <BoardTimeline items={visibleTasks.map(getCardProps).filter(isPlanned)} itemOf={getCardProps} />,
  };
  return views[view]();
}

export function TicketFacts({ ticket, getCardProps }: Pick<BoardTasksProps, 'getCardProps'> & { ticket: BoardTask }) {
  const card = getCardProps(ticket);
  return (
    <>
      <StatusPicker {...card} taskTitle={ticket.title} />
      <PriorityPicker priority={ticket.priority} taskTitle={ticket.title} onChange={card.onPriorityChange} />
      <TaskOwner {...card} />
      <StatusReason ticket={ticket} run={card.run} />
    </>
  );
}
