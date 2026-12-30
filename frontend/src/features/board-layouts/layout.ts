import type { ReactNode } from 'react';
import type { BoardColumn, BoardTask, Ticket } from '@/domain/types';
import type { ColumnDropProps, DropLane } from '@/features/board-columns/useTaskDrag';

export type ParentOf = (ticket: Ticket) => Ticket | undefined;

export interface BoardLayoutProps {
  visibleTasks: readonly BoardTask[];
  columnOf: (task: BoardTask) => BoardColumn;
  tasksInColumn: (items: readonly BoardTask[], column: BoardColumn) => BoardTask[];
  columnDropProps: (column: BoardColumn, lane?: DropLane) => ColumnDropProps;
  renderCard: (task: BoardTask, parent?: Ticket) => ReactNode;
}

export interface LanesProps extends BoardLayoutProps {
  tasks: readonly BoardTask[];
  filtering: boolean;
  collapsedLanes: Record<string, boolean>;
  onToggleLane: (laneId: string) => void;
}
