import type { ReactNode } from 'react';
import type { BoardColumn, BoardTask } from '@/domain/types';
import type { ColumnDropProps } from '@/features/board-columns/useTaskDrag';

export interface BoardLayoutProps {
  visibleTasks: readonly BoardTask[];
  columnOf: (task: BoardTask) => BoardColumn;
  tasksInColumn: (items: readonly BoardTask[], column: BoardColumn) => BoardTask[];
  columnDropProps: (column: BoardColumn, storyId?: string) => ColumnDropProps;
  renderCard: (task: BoardTask, storyTitle?: string) => ReactNode;
}
