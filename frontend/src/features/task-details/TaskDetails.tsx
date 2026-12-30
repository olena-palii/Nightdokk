import type { ReactNode } from 'react';
import { ticketProjectId } from '@/domain/tasks';
import type { BoardTask } from '@/domain/types';
import { DesignOf } from '@/features/design-parts/DesignLinks';
import { ItemKey } from '@/features/item-keys/ItemKey';
import { ProjectLabel } from '@/features/projects/ProjectLabel';
import { TaskTitle } from '@/features/task-title/TaskTitle';
import { TypeIcon } from '@/features/task-type/TypeIcon';
import { useBoardsStore } from '@/store/boards';
import { Button, Panel } from '@/ui';
import { DesignPlaces } from './DesignPlaces';
import { TaskLinks } from './TaskLinks';

export interface TaskDetailsProps {
  task: BoardTask;
  facts: ReactNode;
  onClose: () => void;
}

export function TaskDetails({ task, facts, onClose }: TaskDetailsProps) {
  const { boards } = useBoardsStore();
  return (
    <Panel
      as="section"
      aria-label={`Details of ${task.title}`}
      className="@container flex min-h-0 flex-1 flex-col overflow-hidden in-data-short:overflow-y-auto">
      <div className="shrink-0 space-y-2 border-b border-divider px-4 py-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
            <span className="flex items-center gap-1.5">
              <TypeIcon type={task.type} />
              <ItemKey value={task.key} />
            </span>
            <ProjectLabel projectId={ticketProjectId(task, boards)} />
            <DesignOf taskIds={[task.id]} />
          </div>
          <Button variant="ghost" size="sm" aria-label="Close task details" onClick={onClose}>
            Close
          </Button>
        </div>
        <TaskTitle ticket={task} level={2} />
        <div className="flex flex-wrap items-center gap-3">{facts}</div>
      </div>
      <div className="scroll-surface min-h-0 flex-1 space-y-5 overflow-y-auto p-4 in-data-short:flex-none in-data-short:overflow-visible">
        <DesignPlaces ticket={task.key} />
        <TaskLinks task={task} />
      </div>
    </Panel>
  );
}
