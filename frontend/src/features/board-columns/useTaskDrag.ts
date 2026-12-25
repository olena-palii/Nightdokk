import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { boardColumns, type BoardColumn, type BoardTask } from '@/domain/types';
import { startPointerDrag, type PointerDrag } from './pointerDrag';

interface DropTarget {
  storyId?: string;
  column: BoardColumn;
}

export interface ColumnDropProps {
  isDropTarget: boolean;
  attributes: { 'data-drop-column': BoardColumn; 'data-drop-story': string | undefined };
}

function dropTargetAt(element: Element | null): DropTarget | null {
  const region = element?.closest<HTMLElement>('[data-drop-column]');
  const column = boardColumns.find((name) => name === region?.dataset.dropColumn);
  return region && column ? { column, storyId: region.dataset.dropStory } : null;
}

function useDragInProgress() {
  const drag = useRef<PointerDrag | null>(null);
  useEffect(() => {
    const cancel = () => drag.current?.cancel();
    const keepPageStill = (event: TouchEvent) => {
      if (drag.current?.isLifted() && event.cancelable) event.preventDefault();
    };
    document.addEventListener('touchmove', keepPageStill, { passive: false });
    return () => {
      document.removeEventListener('touchmove', keepPageStill);
      cancel();
    };
  }, []);
  return drag;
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
  const drag = useDragInProgress();
  const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);
  const draggedTask = draggedTaskId ? (tasks.find((task) => task.id === draggedTaskId) ?? null) : null;

  const cardDragProps = (task: BoardTask) => ({
    isDragging: draggedTaskId === task.id,
    onDragPress: (event: PointerEvent<HTMLDivElement>) => {
      const card = event.currentTarget;
      const onCard = event.target instanceof Node && card.contains(event.target);
      if (!onCard || !event.isPrimary || event.button !== 0) return;
      drag.current?.cancel();
      drag.current = startPointerDrag(card, event.nativeEvent, {
        onLift: () => setDraggedTaskId(task.id),
        onOver: (element) => setDropTarget(dropTargetAt(element)),
        onDrop: (element) => {
          const target = dropTargetAt(element);
          if (target) onMove(task.id, target.column);
        },
        onEnd: () => {
          setDraggedTaskId(null);
          setDropTarget(null);
        },
      });
    },
  });

  const columnDropProps = (column: BoardColumn, storyId?: string): ColumnDropProps => ({
    isDropTarget:
      dropTarget !== null &&
      dropTarget.column === column &&
      dropTarget.storyId === storyId &&
      draggedTask !== null &&
      columnOf(draggedTask) !== column &&
      (storyId === undefined || draggedTask.storyId === storyId),
    attributes: { 'data-drop-column': column, 'data-drop-story': storyId },
  });

  return { cardDragProps, columnDropProps };
}
