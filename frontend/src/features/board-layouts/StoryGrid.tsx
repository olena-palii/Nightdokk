import { useState } from 'react';
import { boardColumns, type BoardTask, type Story } from '@/domain/types';
import { COLUMN_LABELS, ColumnName, buildProgressSegments } from '@/features/board-columns/columns';
import { DesignOf } from '@/features/design-parts/DesignLinks';
import { ItemKey } from '@/features/item-keys/ItemKey';
import { Badge, Button, Input, Panel, SegmentedMeter, cx } from '@/ui';
import type { BoardLayoutProps } from './layout';

function AddTaskForm({ storyTitle, onAdd }: { storyTitle: string; onAdd: (title: string) => void }) {
  const [draft, setDraft] = useState('');

  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        const trimmed = draft.trim();
        if (!trimmed) return;
        onAdd(trimmed);
        setDraft('');
      }}>
      <Input
        aria-label={`Add task to ${storyTitle}`}
        placeholder="Add task…"
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        className="w-52 py-1 text-style-caption"
      />
      <Button type="submit" size="sm" variant="secondary" disabled={!draft.trim()}>
        Add task
      </Button>
    </form>
  );
}

type StoryGridProps = BoardLayoutProps & {
  stories: readonly Story[];
  tasks: readonly BoardTask[];
  filtering: boolean;
  collapsedStories: Record<string, boolean>;
  onToggleStory: (storyId: string) => void;
  onAddTask: (storyId: string, title: string) => void;
  needsYou: (task: BoardTask) => boolean;
};

function ColumnHeader({ visibleTasks, columnOf }: Pick<BoardLayoutProps, 'visibleTasks' | 'columnOf'>) {
  return (
    <div className="stick-below-head z-(--layer-sticky) hidden min-h-10 border-b border-divider bg-surface-muted @min-[56rem]:grid @min-[56rem]:grid-cols-5">
      {boardColumns.map((column) => {
        const count = visibleTasks.filter((task) => columnOf(task) === column).length;
        return (
          <div key={column} className="flex items-center justify-between border-r border-border px-3 py-1.5 last:border-r-0">
            <ColumnName column={column} />
            <span className="text-style-caption tabular-nums">{count}</span>
          </div>
        );
      })}
    </div>
  );
}

function CollapseButton({ story, collapsed, onToggle }: { story: Story; collapsed: boolean; onToggle: () => void }) {
  return (
    <Button
      size="sm"
      variant="ghost"
      aria-expanded={!collapsed}
      aria-label={`${collapsed ? 'Expand' : 'Collapse'} ${story.title}`}
      onClick={onToggle}
      className="shrink-0 px-1.5">
      <svg
        aria-hidden="true"
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={`h-3.5 w-3.5 transition-transform ${collapsed ? '-rotate-90' : 'rotate-0'}`}>
        <path d="M4 6l4 4 4-4" />
      </svg>
    </Button>
  );
}

function StoryProgress({
  story,
  storyTasks,
  columnOf,
}: {
  story: Story;
  storyTasks: readonly BoardTask[];
  columnOf: BoardLayoutProps['columnOf'];
}) {
  const storyDone = storyTasks.filter((task) => columnOf(task) === 'done').length;
  const storyPct = storyTasks.length === 0 ? 0 : Math.round((storyDone / storyTasks.length) * 100);
  return (
    <div className="flex shrink-0 items-center gap-2.5">
      <Badge tone="quiet" className="w-12 justify-center tabular-nums">
        {storyDone}/{storyTasks.length}
      </Badge>
      <div className="hidden w-40 shrink-0 xl:block">
        <SegmentedMeter
          segments={buildProgressSegments(storyTasks, columnOf)}
          total={storyTasks.length}
          valueNow={storyPct}
          label={`${story.title} progress`}
        />
      </div>
    </div>
  );
}

function StoryColumns({
  story,
  visibleStoryTasks,
  tasksInColumn,
  columnDropProps,
  renderCard,
}: {
  story: Story;
  visibleStoryTasks: readonly BoardTask[];
} & Pick<BoardLayoutProps, 'tasksInColumn' | 'columnDropProps' | 'renderCard'>) {
  return (
    <div className="grid grid-cols-1 divide-y divide-divider @min-[56rem]:grid-cols-5 @min-[56rem]:divide-x @min-[56rem]:divide-y-0">
      {boardColumns.map((column) => {
        const columnTasks = tasksInColumn(visibleStoryTasks, column);
        const { isDropTarget, attributes } = columnDropProps(column, story.id);

        return (
          <div
            key={column}
            role="region"
            aria-label={`${story.title} ${COLUMN_LABELS[column]}`}
            {...attributes}
            className={cx(
              'flex min-h-10 @min-[56rem]:min-h-24 flex-col gap-2 bg-surface/60 p-1.5 xl:p-2.5 transition-colors',
              isDropTarget && 'bg-highlight/50 ring-1 ring-inset ring-highlight-border',
            )}>
            <div className="flex items-center justify-between @min-[56rem]:hidden">
              <span className="text-style-overline">{COLUMN_LABELS[column]}</span>
              <span className="text-style-caption">{columnTasks.length}</span>
            </div>
            {columnTasks.map((task) => renderCard(task))}
          </div>
        );
      })}
    </div>
  );
}

function StoryRow({ story, ...props }: Omit<StoryGridProps, 'stories'> & { story: Story }) {
  const { tasks, visibleTasks, filtering, collapsedStories, onToggleStory, onAddTask, needsYou, columnOf } = props;
  const storyTasks = tasks.filter((task) => task.storyId === story.id);
  const visibleStoryTasks = visibleTasks.filter((task) => task.storyId === story.id);
  if (filtering && !visibleStoryTasks.length) return null;
  const waiting = visibleStoryTasks.filter(needsYou).length;
  const collapsed = Boolean(collapsedStories[story.id]);

  return (
    <section aria-label={`Story: ${story.title}`}>
      <div className="relative z-(--layer-page) flex min-h-10 flex-wrap items-center justify-between gap-3 border-b border-divider bg-surface-muted px-3 py-1">
        <div className="flex min-w-[min(14rem,100%)] flex-1 flex-wrap items-center gap-x-2.5 gap-y-1">
          <CollapseButton story={story} collapsed={collapsed} onToggle={() => onToggleStory(story.id)} />
          <ItemKey value={story.key} />
          <h3 className="text-style-subheading min-w-40 flex-1 wrap-break-word">{story.title}</h3>
          <DesignOf taskIds={storyTasks.map(({ id }) => id)} />
          {waiting > 0 && <Badge tone="quiet">{waiting} for you</Badge>}
          <StoryProgress story={story} storyTasks={storyTasks} columnOf={columnOf} />
        </div>
        <AddTaskForm storyTitle={story.title} onAdd={(title) => onAddTask(story.id, title)} />
      </div>

      {!collapsed ? <StoryColumns story={story} visibleStoryTasks={visibleStoryTasks} {...props} /> : null}
    </section>
  );
}

export function StoryGrid({ stories, ...props }: StoryGridProps) {
  return (
    <Panel className="overflow-x-clip" padding="none">
      <ColumnHeader visibleTasks={props.visibleTasks} columnOf={props.columnOf} />

      <div className="divide-y divide-divider">
        {stories.map((story) => (
          <StoryRow key={story.id} story={story} {...props} />
        ))}
      </div>
    </Panel>
  );
}
