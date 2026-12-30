import type { BoardColumn, BoardTask, Story } from '@/domain/types';
import { DesignOf } from '@/features/design-parts/DesignLinks';
import { ToCheckBadge } from '@/features/task-comments/ToCheckBadge';
import { StatusLabel } from '@/features/task-status/StatusLabel';
import { ParentName } from '@/features/task-type/ParentName';
import { TypeIcon } from '@/features/task-type/TypeIcon';
import { ItemKey } from '@/features/item-keys/ItemKey';
import { cx, focusRing } from '@/ui';
import { Lanes, type Lane } from './Lanes';
import type { LanesProps, ParentOf } from './layout';

const NO_STORY = 'no-story';

const isClosing = (column: BoardColumn) => column === 'review' || column === 'done';

export function storyLaneIds(stories: readonly Story[], tasks: readonly BoardTask[], laneOf: ParentOf): string[] {
  return [...stories.map(({ id }) => id), ...(tasks.some((task) => !laneOf(task)) ? [NO_STORY] : [])];
}

const LOOSE_LANE: Omit<Lane, 'holds'> = {
  id: NO_STORY,
  kind: 'Tasks',
  title: 'Without a story',
  heading: <h3 className="text-style-subheading min-w-40 flex-1">Without a story</h3>,
};

export function StoryGrid({
  stories,
  parentOf,
  laneOf,
  onOpenStory,
  ...props
}: LanesProps & { stories: readonly Story[]; parentOf: ParentOf; laneOf: ParentOf; onOpenStory: (storyId: string) => void }) {
  const lanes = stories.map((story): Lane => {
    const holds: Lane['holds'] = (task) => laneOf(task)?.id === story.id;
    return {
      id: story.id,
      kind: 'Story',
      title: story.title,
      holds,
      parentOf: (task) => (task === story || task.parentId === story.id ? undefined : parentOf(task)),
      heading: (
        <>
          <span className="flex items-center gap-1.5">
            <TypeIcon type="story" />
            <ItemKey value={story.key} />
          </span>
          <h3 className="text-style-subheading min-w-40 flex-1 wrap-break-word">
            <button
              type="button"
              onClick={() => onOpenStory(story.id)}
              className={cx('cursor-pointer text-left font-[inherit] hover:underline', focusRing)}>
              {story.title}
            </button>
            <ParentName parent={parentOf(story)} />
          </h3>
          {isClosing(props.columnOf(story)) ? <StatusLabel status={props.columnOf(story)} /> : null}
          <ToCheckBadge ticket={story} />
          <DesignOf taskIds={props.tasks.filter(holds).map(({ id }) => id)} />
        </>
      ),
    };
  });
  const loose: Lane = { ...LOOSE_LANE, holds: (task) => !laneOf(task), parentOf };
  return <Lanes lanes={props.tasks.some(loose.holds) ? [...lanes, loose] : lanes} {...props} />;
}
