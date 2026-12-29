import type { ReactNode } from 'react';
import type { BoardColumn, BoardTask } from '@/domain/types';
import type { ColumnDropProps, DropLane } from '@/features/board-columns/useTaskDrag';

export interface BoardLayoutProps {
  visibleTasks: readonly BoardTask[];
  columnOf: (task: BoardTask) => BoardColumn;
  tasksInColumn: (items: readonly BoardTask[], column: BoardColumn) => BoardTask[];
  columnDropProps: (column: BoardColumn, lane?: DropLane) => ColumnDropProps;
  renderCard: (task: BoardTask, storyTitle?: string) => ReactNode;
}

export interface LanesProps extends BoardLayoutProps {
  tasks: readonly BoardTask[];
  filtering: boolean;
  collapsedLanes: Record<string, boolean>;
  onToggleLane: (laneId: string) => void;
  needsYou: (task: BoardTask) => boolean;
}
