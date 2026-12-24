import type { IssueRecord } from '@/domain/types';

import { useRefusal } from '@/features/item-keys/useRefusal';
import { useBoardsStore } from '@/store/boards';
import { useIssuesStore } from '@/store/issues';

export function useIssueTaskLinker(issue: IssueRecord) {
  const { tasks } = useBoardsStore();
  const { linkIssueTask, unlinkIssueTask } = useIssuesStore();
  const { refusal, attempt, clear } = useRefusal();
  const linked = issue.taskIds.map((id) => {
    const task = tasks.find((item) => item.id === id);
    if (!task) throw new Error(`Issue ${issue.id} links unknown task ${id}`);
    return { id, key: task.key, title: task.title };
  });
  const linker = {
    issueKey: issue.key,
    linked,
    refusal,
    onLink: (key: string) => attempt(linkIssueTask(issue.id, key)),
    onDraftChange: clear,
    onUnlink: (taskId: string) => unlinkIssueTask(issue.id, taskId),
  };
  return { linker, clearRefusal: clear };
}
