import { useState } from 'react';
import type { TicketBook } from '@/domain/ticketBook';
import type { BoardTask, Story } from '@/domain/types';
import { blocksLaneIds } from '@/features/board-blocks/BlocksGrid';
import { storyLaneIds } from '@/features/board-layouts/StoryGrid';
import type { ParentOf } from '@/features/board-layouts/layout';
import { priorityLaneIds } from '@/features/board-priorities/PriorityGrid';
import { useTicketBook } from '@/features/ticket-book/useTicketBook';
import type { BoardView } from '@/features/board-views/BoardViewButtons';

interface LaneSources {
  stories: readonly Story[];
  tasks: readonly BoardTask[];
  laneOfTask: ParentOf;
}

function laneIdsOf(view: BoardView, { stories, tasks, laneOfTask }: LaneSources, blocksCount: TicketBook['blocksCount']): string[] {
  if (view === 'story') return storyLaneIds(stories, tasks, laneOfTask);
  if (view === 'blocks') return blocksLaneIds(tasks, blocksCount);
  return view === 'priority' ? priorityLaneIds(tasks) : [];
}

function useLaneCollapse(laneIds: readonly string[]) {
  const [collapsedLanes, setCollapsedLanes] = useState<Record<string, boolean>>({});
  const allCollapsed = laneIds.length > 0 && laneIds.every((id) => Boolean(collapsedLanes[id]));

  const toggleLane = (id: string) => setCollapsedLanes((prev) => ({ ...prev, [id]: !prev[id] }));

  const toggleAllLanes = () => {
    setCollapsedLanes((prev) => ({ ...prev, ...Object.fromEntries(laneIds.map((id) => [id, !allCollapsed])) }));
  };

  return { laneIds, collapsedLanes, allCollapsed, toggleLane, toggleAllLanes };
}

export function useBoardLanes(view: BoardView, sources: LaneSources) {
  const { blocksCount } = useTicketBook();
  return useLaneCollapse(laneIdsOf(view, sources, blocksCount));
}
