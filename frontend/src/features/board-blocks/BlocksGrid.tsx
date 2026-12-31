import type { TicketBook } from '@/domain/ticketBook';
import type { BoardTask } from '@/domain/types';
import { Lanes, type Lane } from '@/features/board-layouts/Lanes';
import type { LanesProps, ParentOf } from '@/features/board-layouts/layout';
import { useTicketBook } from '@/features/ticket-book/useTicketBook';

type BlocksCount = TicketBook['blocksCount'];

const GROUPS = [
  { from: 5, title: 'Blocks 5 or more tasks' },
  { from: 2, title: 'Blocks 2 to 4 tasks' },
  { from: 1, title: 'Blocks 1 task' },
  { from: 0, title: 'Blocks nothing' },
] as const;

const groupOf = (count: number) => GROUPS.find(({ from }) => count >= from);

const laneId = (from: number) => `blocks-${String(from)}`;

function usedGroups(tasks: readonly BoardTask[], blocksCount: BlocksCount) {
  const used = new Set(tasks.map((task) => groupOf(blocksCount(task))));
  return GROUPS.filter((group) => used.has(group));
}

export function blocksLaneIds(tasks: readonly BoardTask[], blocksCount: BlocksCount): string[] {
  return usedGroups(tasks, blocksCount).map(({ from }) => laneId(from));
}

export function BlocksGrid({ parentOf, tasksInColumn, ...props }: LanesProps & { parentOf: ParentOf }) {
  const { blocksCount } = useTicketBook();
  const lanes = usedGroups(props.tasks, blocksCount).map((group): Lane => ({
    id: laneId(group.from),
    kind: 'Group',
    title: group.title,
    holds: (task) => groupOf(blocksCount(task)) === group,
    parentOf,
    heading: <h3 className="flex min-w-24 flex-1 items-center text-style-subheading">{group.title}</h3>,
  }));
  const mostFirst: LanesProps['tasksInColumn'] = (items, column) =>
    tasksInColumn(items, column).sort((a, b) => blocksCount(b) - blocksCount(a));
  return <Lanes lanes={lanes} tasksInColumn={mostFirst} {...props} />;
}
