import { dependents } from '@/domain/dependencies';
import { findByKey } from '@/domain/keys';
import { taskColumn } from '@/domain/tasks';
import type { BoardTask } from '@/domain/types';
import { KeyForm } from '@/features/item-keys/KeyForm';
import { KeyedRows } from '@/features/item-keys/KeyedRows';
import { useRefusal } from '@/features/item-keys/useRefusal';
import { DependencyEditor } from '@/features/task-dependencies/DependencyEditor';
import { useBoardsStore } from '@/store/boards';
import { useIssuesStore } from '@/store/issues';
import { useRunsStore } from '@/store/runs';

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

export function TaskLinks({ task }: { task: BoardTask }) {
  const { tasks, addTaskDependency, removeTaskDependency } = useBoardsStore();
  const { runs } = useRunsStore();
  const waitsForRefusal = useRefusal();
  const waitedForByRefusal = useRefusal();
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

  return (
    <>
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
    </>
  );
}
