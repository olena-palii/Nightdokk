import { useState, type DragEvent } from 'react';
import type { BoardColumn, BoardTask } from '@/domain/types';

export interface ColumnDropProps {
  isDropTarget: boolean;
  handlers: {
    onDragOver: (event: DragEvent<HTMLElement>) => void;
    onDragLeave: (event: DragEvent<HTMLElement>) => void;
    onDrop: (event: DragEvent<HTMLElement>) => void;
  };
}

export function useTaskDrag({
  tasks,
  columnOf,
  onMove,
}: {
  tasks: readonly BoardTask[];
  columnOf: (task: BoardTask) => BoardColumn;
  onMove: (taskId: string, column: BoardColumn) => void;
}) {
  const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{ storyId?: string; column: BoardColumn } | null>(null);
  const draggedTask = draggedTaskId ? (tasks.find((task) => task.id === draggedTaskId) ?? null) : null;

  const clearDragState = () => {
    setDraggedTaskId(null);
    setDropTarget(null);
  };

  const cardDragProps = (task: BoardTask) => ({
    isDragging: draggedTaskId === task.id,
    onDragStart: (event: DragEvent<HTMLDivElement>) => {
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', task.id);
      setDraggedTaskId(task.id);
    },
    onDragEnd: clearDragState,
  });

  const columnDropProps = (column: BoardColumn, storyId?: string): ColumnDropProps => {
    const isDropTarget =
      dropTarget !== null &&
      dropTarget.column === column &&
      dropTarget.storyId === storyId &&
      draggedTask !== null &&
      columnOf(draggedTask) !== column &&
      (storyId === undefined || draggedTask.storyId === storyId);

    return {
      isDropTarget,
      handlers: {
        onDragOver: (event: DragEvent<HTMLElement>) => {
          event.preventDefault();
          event.dataTransfer.dropEffect = 'move';
          if (dropTarget === null || dropTarget.column !== column || dropTarget.storyId !== storyId) {
            setDropTarget({ storyId, column });
          }
        },
        onDragLeave: (event: DragEvent<HTMLElement>) => {
          const next = event.relatedTarget as Node | null;
          if (next && event.currentTarget.contains(next)) return;
          setDropTarget((prev) => (prev !== null && prev.column === column && prev.storyId === storyId ? null : prev));
        },
        onDrop: (event: DragEvent<HTMLElement>) => {
          event.preventDefault();
          const taskId = event.dataTransfer.getData('text/plain') || draggedTaskId;
          if (taskId) {
            onMove(taskId, column);
          }
          clearDragState();
        },
      },
    };
  };

  return { cardDragProps, columnDropProps };
}
