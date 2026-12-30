import { comparePriority, priorities, priorityLabel, type Priority } from '@/domain/priority';
import type { BoardTask, Story } from '@/domain/types';
import { Lanes, type Lane } from '@/features/board-layouts/Lanes';
import type { LanesProps } from '@/features/board-layouts/layout';
import { PriorityBadge } from '@/features/priority-badge/PriorityBadge';

export function priorityLaneIds(tasks: readonly BoardTask[]): string[] {
  return usedPriorities(tasks).map(laneId);
}

function usedPriorities(tasks: readonly BoardTask[]): (Priority | null)[] {
  return [...priorities, null].filter((priority) => tasks.some((task) => task.priority === priority)).sort(comparePriority);
}

function laneId(priority: Priority | null): string {
  return `priority-${priority ?? 'none'}`;
}

export function PriorityGrid({ storyById, ...props }: LanesProps & { storyById: ReadonlyMap<string | null, Story> }) {
  const lanes = usedPriorities(props.tasks).map((priority): Lane => ({
    id: laneId(priority),
    kind: 'Priority',
    title: priorityLabel(priority),
    holds: (task) => task.priority === priority,
    storyTitleOf: (task) => storyById.get(task.parentId)?.title,
    heading: (
      <h3 className="flex min-w-24 flex-1 items-center text-style-subheading">
        {priority ? <PriorityBadge priority={priority} /> : priorityLabel(null)}
      </h3>
    ),
  }));
  return <Lanes lanes={lanes} {...props} />;
}
