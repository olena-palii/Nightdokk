import type { BoardTask, IssueRecord } from './types';

export function issueLinkRefusal(
  issue: IssueRecord,
  typedKey: string,
  task: BoardTask | undefined,
  taskProjectId: (task: BoardTask) => string,
): string | null {
  if (!task) return `No task has the key ${typedKey.trim().toUpperCase()}.`;
  if (taskProjectId(task) !== issue.projectId) {
    return `${task.key} is in another project; link a task of ${issue.key.replace(/-\d+$/, '')}.`;
  }
  if (issue.taskIds.includes(task.id)) return `${task.key} is already linked.`;
  return null;
}
