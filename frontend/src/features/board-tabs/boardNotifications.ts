import { isReadyForYou, isRequest } from '@/domain/attention';
import { planNeedsYou, taskRun } from '@/domain/tasks';
import type { BoardTask, Run, Story } from '@/domain/types';

export interface BoardNotificationCounts {
  waitingManagers: number;
  waitingAgents: number;
  waitingPlans: number;
  total: number;
}

function isRunWaitingForUser(run: Run): boolean {
  return isRequest(run) || isReadyForYou(run);
}

export function getBoardNotificationCounts({
  boardId,
  stories,
  tasks,
  runs,
  unreadBoardChatCounts,
}: {
  boardId: string;
  stories: readonly Story[];
  tasks: readonly BoardTask[];
  runs: readonly Run[];
  unreadBoardChatCounts: Record<string, number>;
}): BoardNotificationCounts {
  const waitingManagers = (unreadBoardChatCounts[boardId] ?? 0) > 0 ? 1 : 0;

  const storyIds = new Set(stories.filter((story) => story.boardId === boardId).map((story) => story.id));
  const boardTasks = tasks.filter((task) => storyIds.has(task.storyId));

  const runsById = new Map(runs.map((run) => [run.id, run]));
  const waitingRunIds = new Set<string>();
  for (const task of boardTasks) {
    const run = taskRun(task, runsById);
    if (run && isRunWaitingForUser(run)) waitingRunIds.add(run.id);
  }
  const waitingPlans = boardTasks.filter((task) => task.work.kind === 'planning' && planNeedsYou(task.work.plan)).length;
  const waitingAgents = waitingRunIds.size;

  return {
    waitingManagers,
    waitingAgents,
    waitingPlans,
    total: waitingManagers + waitingAgents + waitingPlans,
  };
}

export function formatBoardNotificationTitle(counts: BoardNotificationCounts): string {
  const parts: string[] = [];
  if (counts.waitingManagers > 0) {
    parts.push(`${String(counts.waitingManagers)} ${counts.waitingManagers === 1 ? 'manager' : 'managers'}`);
  }
  if (counts.waitingAgents > 0) {
    parts.push(`${String(counts.waitingAgents)} ${counts.waitingAgents === 1 ? 'agent' : 'agents'}`);
  }
  if (counts.waitingPlans > 0) {
    parts.push(`${String(counts.waitingPlans)} ${counts.waitingPlans === 1 ? 'plan' : 'plans'}`);
  }
  return parts.length > 0 ? `${parts.join(', ')} waiting` : '';
}
