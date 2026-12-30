import type { BoardColumn, BoardTask, Story } from '@/domain/types';
import { DesignOf } from '@/features/design-parts/DesignLinks';
import { ToCheckBadge } from '@/features/task-comments/ToCheckBadge';
import { StatusLabel } from '@/features/task-status/StatusLabel';
import { TypeIcon } from '@/features/task-type/TypeIcon';
import { ItemKey } from '@/features/item-keys/ItemKey';
import { cx, focusRing } from '@/ui';
import { Lanes, type Lane } from './Lanes';
import type { LanesProps } from './layout';

const NO_STORY = 'no-story';

const isClosing = (column: BoardColumn) => column === 'review' || column === 'done';

export function storyLaneIds(stories: readonly Story[], tasks: readonly BoardTask[]): string[] {
  return [...stories.map(({ id }) => id), ...(tasks.some(({ parentId }) => parentId === null) ? [NO_STORY] : [])];
}

const LOOSE_LANE: Lane = {
  id: NO_STORY,
  kind: 'Tasks',
  title: 'Without a story',
  holds: (task) => task.parentId === null,
  heading: <h3 className="text-style-subheading min-w-40 flex-1">Without a story</h3>,
};

export function StoryGrid({
  stories,
  onOpenStory,
  ...props
}: LanesProps & { stories: readonly Story[]; onOpenStory: (storyId: string) => void }) {
  const lanes = stories.map((story): Lane => {
    const holds: Lane['holds'] = (task) => task.parentId === story.id;
    return {
      id: story.id,
      kind: 'Story',
      title: story.title,
      holds,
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
          </h3>
          {isClosing(props.columnOf(story)) ? <StatusLabel status={props.columnOf(story)} /> : null}
          <ToCheckBadge ticket={story} />
          <DesignOf taskIds={props.tasks.filter(holds).map(({ id }) => id)} />
        </>
      ),
    };
  });
  const hasLoose = props.tasks.some(LOOSE_LANE.holds);
  return <Lanes lanes={hasLoose ? [...lanes, LOOSE_LANE] : lanes} {...props} />;
}
