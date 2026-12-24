import type { Board, BoardTask, Story } from '@/domain/types';
import { Button, EmptyState, Panel } from '@/ui';
import { TaskPlanDialog } from '@/features/task-planning/TaskPlanPanel';
import { FlatColumns } from '@/features/board-layouts/FlatColumns';
import { StoryGrid } from '@/features/board-layouts/StoryGrid';
import type { BoardLayoutProps } from '@/features/board-layouts/layout';
import { useBoardsStore } from '@/store/boards';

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

export interface BoardTasksProps extends BoardLayoutProps {
  board: Board;
  groupBy: BoardGrouping;
  stories: readonly Story[];
  storyById: ReadonlyMap<string, Story>;
  tasks: readonly BoardTask[];
  filtering: boolean;
  collapsedStories: Record<string, boolean>;
  onToggleStory: (storyId: string) => void;
  needsYou: (task: BoardTask) => boolean;
}

export function BoardTasks({ board, groupBy, stories, storyById, ...props }: BoardTasksProps) {
  const { addTask } = useBoardsStore();
  if (stories.length === 0) {
    return (
      <Panel>
        <EmptyState>No stories on this board yet.</EmptyState>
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
    return <StoryGrid stories={stories} onAddTask={addTask} {...props} />;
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

export function BoardPlanDialog({ planTaskId, onClose }: { planTaskId: string | null; onClose: () => void }) {
  const { tasks, answerPlanQuestion, requestPlanChange, startAgent } = useBoardsStore();
  const planTask = tasks.find((task) => task.id === planTaskId);
  if (planTask?.work.kind !== 'planning' || planTask.work.plan.state === 'not_started') return null;
  return (
    <TaskPlanDialog
      task={planTask}
      plan={planTask.work.plan}
      onAnswer={(answer) => answerPlanQuestion(planTask.id, answer)}
      onRequestChange={() => requestPlanChange(planTask.id)}
      onApprove={() => {
        startAgent(planTask.id);
        onClose();
      }}
      onClose={onClose}
    />
  );
}
