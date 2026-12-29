import { useState } from 'react';
import { dependents } from '@/domain/dependencies';
import { findByKey } from '@/domain/keys';
import { taskColumn, taskProjectId } from '@/domain/tasks';
import type { BoardTask } from '@/domain/types';

import { Button, Dialog, Input } from '@/ui';
import { DesignPlaces } from './DesignPlaces';
import { DesignOf } from '@/features/design-parts/DesignLinks';
import { ItemKey } from '@/features/item-keys/ItemKey';
import { KeyForm } from '@/features/item-keys/KeyForm';
import { KeyedRows } from '@/features/item-keys/KeyedRows';
import { useRefusal } from '@/features/item-keys/useRefusal';
import { ProjectLabel } from '@/features/projects/ProjectLabel';
import { PriorityPicker } from '@/features/task-priority/PriorityPicker';
import { DependencyEditor } from '@/features/task-dependencies/DependencyEditor';
import { useIssuesStore } from '@/store/issues';
import { useBoardsStore } from '@/store/boards';
import { useRunsStore } from '@/store/runs';

export interface TaskDetailsDialogProps {
  taskId: string;
  onClose: () => void;
}

function TaskNameField({ value, onChange, onEnter }: { value: string; onChange: (value: string) => void; onEnter: () => void }) {
  return (
    <div className="space-y-1">
      <label htmlFor="task-name-input" className="text-style-label block">
        Task name
      </label>
      <Input
        id="task-name-input"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            onEnter();
          }
        }}
        className="w-full"
      />
    </div>
  );
}

function FixesIssuesSection({ task }: { task: BoardTask }) {
  const { issues, linkIssueTask, unlinkIssueTask } = useIssuesStore();
  const issueRefusal = useRefusal();
  const fixes = issues.filter((issue) => issue.taskIds.includes(task.id));

  const linkByKey = (key: string) => {
    const issue = findByKey(issues, key);
    if (!issue) return issueRefusal.attempt(`No issue has the key ${key.trim().toUpperCase()}.`);
    return issueRefusal.attempt(linkIssueTask(issue.id, task.key));
  };

  return (
    <section aria-label="Fixes issues" className="space-y-2">
      <h3 className="text-style-overline">Fixes issues</h3>
      <KeyForm
        label={`Issue fixed by ${task.key}`}
        submitLabel="Link issue"
        refusal={issueRefusal.refusal}
        onSubmit={linkByKey}
        onDraftChange={issueRefusal.clear}
      />
      {fixes.length === 0 ? (
        <p className="text-style-caption">No issue is linked to {task.key}.</p>
      ) : (
        <KeyedRows
          rows={fixes.map(({ id, key, title, state }) => ({ id, key, title, note: state }))}
          removeLabel={(key) => `Unlink ${key}`}
          onRemove={(issueId) => unlinkIssueTask(issueId, task.id)}
        />
      )}
    </section>
  );
}

export function TaskDetailsDialog({ taskId, onClose }: TaskDetailsDialogProps) {
  const { tasks, stories, boards, renameTask, setTaskPriority, addTaskDependency, removeTaskDependency } = useBoardsStore();
  const { runs } = useRunsStore();
  const waitsForRefusal = useRefusal();
  const waitedForByRefusal = useRefusal();
  const task = tasks.find((item) => item.id === taskId);
  if (!task) throw new Error(`Unknown task ${taskId}`);

  const [titleDraft, setTitleDraft] = useState(task.title);
  const saved = `${task.id} ${task.title}`;
  const [draftedFrom, setDraftedFrom] = useState(saved);
  if (draftedFrom !== saved) {
    setDraftedFrom(saved);
    setTitleDraft(task.title);
  }
  const trimmedTitle = titleDraft.trim();

  const runsById = new Map(runs.map((run) => [run.id, run]));
  const tasksById = new Map(tasks.map((item) => [item.id, item]));
  const row = (item: BoardTask) => ({
    id: item.id,
    key: item.key,
    title: item.title,
    note: taskColumn(item, runsById) === 'done' ? 'done' : 'not done',
  });
  const waitsFor = task.waitsFor.map((id) => {
    const dependency = tasksById.get(id);
    if (!dependency) throw new Error(`Task ${task.id} waits for unknown task ${id}`);
    return row(dependency);
  });

  const addDependent = (key: string) => {
    const dependent = findByKey(tasks, key);
    if (!dependent) return waitedForByRefusal.attempt(`No task has the key ${key.trim().toUpperCase()}.`);
    return waitedForByRefusal.attempt(addTaskDependency(dependent.id, task.key));
  };

  const handleSave = () => {
    if (!trimmedTitle) return;
    if (trimmedTitle !== task.title) renameTask(task.id, trimmedTitle);
    onClose();
  };

  return (
    <Dialog open title={task.title} onClose={onClose} className="max-w-xl">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <ItemKey value={task.key} />
          <ProjectLabel projectId={taskProjectId(task, stories, boards)} />
          <PriorityPicker priority={task.priority} taskTitle={task.title} onChange={(priority) => setTaskPriority(task.id, priority)} />
          <DesignOf taskIds={[task.id]} />
        </div>
        <TaskNameField value={titleDraft} onChange={setTitleDraft} onEnter={handleSave} />
        <DesignPlaces ticket={task.key} />
        <DependencyEditor
          taskKey={task.key}
          waitsFor={waitsFor}
          waitedForBy={dependents(task, tasks).map(row)}
          refusal={waitsForRefusal.refusal}
          waitedForByRefusal={waitedForByRefusal.refusal}
          onAdd={(key) => waitsForRefusal.attempt(addTaskDependency(task.id, key))}
          onDraftChange={waitsForRefusal.clear}
          onRemove={(id) => removeTaskDependency(task.id, id)}
          onAddWaitedForBy={addDependent}
          onWaitedForByDraftChange={waitedForByRefusal.clear}
          onRemoveWaitedForBy={(dependentId) => removeTaskDependency(dependentId, task.id)}
        />
        <FixesIssuesSection task={task} />
        <div className="flex items-center justify-end gap-2 border-t border-divider pt-3">
          <Button type="button" variant="ghost" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" variant="primary" size="sm" disabled={!trimmedTitle} onClick={handleSave}>
            Save
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
