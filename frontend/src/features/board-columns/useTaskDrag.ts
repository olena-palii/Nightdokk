import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { boardColumns, type BoardColumn, type BoardTask } from '@/domain/types';
import { startPointerDrag, type PointerDrag } from './pointerDrag';

export interface DropLane {
  id: string;
  holds: (task: BoardTask) => boolean;
}

interface DropTarget {
  laneId?: string;
  column: BoardColumn;
}

export interface ColumnDropProps {
  isDropTarget: boolean;
  attributes: { 'data-drop-column': BoardColumn; 'data-drop-lane': string | undefined };
}

function dropTargetAt(element: Element | null): DropTarget | null {
  const region = element?.closest<HTMLElement>('[data-drop-column]');
  const column = boardColumns.find((name) => name === region?.dataset.dropColumn);
  return region && column ? { column, laneId: region.dataset.dropLane } : null;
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
  canMove,
  onMove,
}: {
  tasks: readonly BoardTask[];
  canMove: (task: BoardTask, column: BoardColumn) => boolean;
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
          if (target && canMove(task, target.column)) onMove(task.id, target.column);
        },
        onEnd: () => {
          setDraggedTaskId(null);
          setDropTarget(null);
        },
      });
    },
  });

  const columnDropProps = (column: BoardColumn, lane?: DropLane): ColumnDropProps => ({
    isDropTarget:
      dropTarget !== null &&
      dropTarget.column === column &&
      dropTarget.laneId === lane?.id &&
      draggedTask !== null &&
      canMove(draggedTask, column) &&
      (lane === undefined || lane.holds(draggedTask)),
    attributes: { 'data-drop-column': column, 'data-drop-lane': lane?.id },
  });

  return { cardDragProps, columnDropProps };
}
