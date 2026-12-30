import type { Board, Story } from '@/domain/types';
import { Button, EmptyState, Panel } from '@/ui';
import { FlatColumns } from '@/features/board-layouts/FlatColumns';
import { StoryGrid } from '@/features/board-layouts/StoryGrid';
import type { LanesProps } from '@/features/board-layouts/layout';

export type BoardGrouping = 'stories' | 'flat';

export function BoardGroupingButtons({ groupBy, onChange }: { groupBy: BoardGrouping; onChange: (groupBy: BoardGrouping) => void }) {
  return (
    <div className="flex items-center gap-1.5" role="group" aria-label="Board grouping">
      <Button
        size="sm"
        variant={groupBy === 'stories' ? 'primary' : 'secondary'}
        aria-pressed={groupBy === 'stories'}
        onClick={() => onChange('stories')}>
        Grouped by story
      </Button>
      <Button
        size="sm"
        variant={groupBy === 'flat' ? 'primary' : 'secondary'}
        aria-pressed={groupBy === 'flat'}
        onClick={() => onChange('flat')}>
        All tasks
      </Button>
    </div>
  );
}

export interface BoardTasksProps extends LanesProps {
  board: Board;
  groupBy: BoardGrouping;
  stories: readonly Story[];
  storyById: ReadonlyMap<string | null, Story>;
}

export function BoardTasks({ board, groupBy, stories, storyById, ...props }: BoardTasksProps) {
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
  if (groupBy === 'stories') {
    return <StoryGrid stories={stories} {...props} />;
  }
  return (
    <FlatColumns
      visibleTasks={props.visibleTasks}
      storyById={storyById}
      tasksInColumn={props.tasksInColumn}
      columnDropProps={props.columnDropProps}
      renderCard={props.renderCard}
    />
  );
}
