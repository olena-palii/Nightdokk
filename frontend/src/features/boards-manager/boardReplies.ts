import { findByKey } from '@/domain/keys';
import { taskRun } from '@/domain/tasks';
import { ticketBook } from '@/domain/ticketBook';
import type { Board, BoardColumn, BoardTask, PrototypeProject, Run, Story } from '@/domain/types';
import { firstReply, mentions, readPrompt, type Prompt } from '@/features/manager-chat/replyRules';

export interface BoardContext {
  board: Board | null;
  project: PrototypeProject | null;
  stories: Story[];
  tasks: BoardTask[];
  todo: BoardTask[];
  ready: BoardTask[];
  doing: BoardTask[];
  done: BoardTask[];
  runsById: Map<string, Run>;
}

interface BoardSources {
  activeBoardId: string | null;
  visibleBoards: readonly Board[];
  projects: readonly PrototypeProject[];
  selectedProjectIds: readonly string[];
  stories: readonly Story[];
  tasks: readonly BoardTask[];
  runs: readonly Run[];
}

function pickBoard({ activeBoardId, visibleBoards }: BoardSources): Board | null {
  const active = activeBoardId ? visibleBoards.find((item) => item.id === activeBoardId) : undefined;
  return active ?? visibleBoards[0] ?? null;
}

function pickProject(board: Board | null, { projects, selectedProjectIds }: BoardSources) {
  const ofBoard = board ? projects.find((item) => item.id === board.projectId) : undefined;
  const onlySelected = selectedProjectIds.length === 1 ? projects.find((item) => item.id === selectedProjectIds[0]) : undefined;
  return ofBoard ?? onlySelected ?? null;
}

export function boardContext(sources: BoardSources): BoardContext {
  const board = pickBoard(sources);
  const project = pickProject(board, sources);
  const boardStories = board ? sources.stories.filter((story) => story.boardId === board.id) : [];

  const runsById = new Map(sources.runs.map((run) => [run.id, run]));
  const { columnOf, partsOf } = ticketBook([...sources.stories, ...sources.tasks], sources.runs);
  const storiesToDo = boardStories.filter((story) => partsOf(story).length === 0);
  const boardTasks = [...sources.tasks.filter((task) => task.boardId === board?.id), ...storiesToDo];
  const inColumns = (...columns: BoardColumn[]) => boardTasks.filter((task) => columns.includes(columnOf(task)));

  return {
    board,
    project,
    stories: boardStories,
    tasks: boardTasks,
    todo: inColumns('backlog', 'ready'),
    ready: inColumns('ready').filter((task) => task.work.kind !== 'agent' && partsOf(task).length === 0),
    doing: inColumns('doing', 'review'),
    done: inColumns('done'),
    runsById,
  };
}

export function boardThreadKey(ctx: BoardContext): string {
  return ctx.board?.id ?? ctx.project?.id ?? 'workspace';
}

export function boardChatTitle(ctx: BoardContext): string {
  return ctx.board?.name ?? ctx.project?.name ?? 'Workspace';
}

function scopeLabel(ctx: BoardContext): string {
  if (!ctx.board) return ctx.project ? ctx.project.name : 'selected projects';
  return `${ctx.board.name}${ctx.project ? ` (${ctx.project.name})` : ''}`;
}

function runBlocker(run: Run): string | null {
  if (run.archived) return null;
  switch (run.status.state) {
    case 'waiting_input':
      return `waiting for your input on ${run.id}`;
    case 'paused_limit':
      return `paused on quota until ${run.status.resumeAt}`;
    case 'failed':
      return `run ${run.id} failed`;
  }
  return run.pr?.review === 'awaiting_you' ? `PR #${String(run.pr.number)} awaiting your review` : null;
}

function taskBlocker(task: BoardTask, runsById: Map<string, Run>): string | null {
  const run = taskRun(task, runsById);
  const fromRun = run ? runBlocker(run) : null;
  if (fromRun) return fromRun;
  return task.work.kind === 'human' && task.work.column === 'review' ? 'in Review column' : null;
}

function describeBlockers(ctx: BoardContext): string[] {
  return ctx.tasks.flatMap((task) => {
    const blocker = taskBlocker(task, ctx.runsById);
    return blocker ? [`"${task.title}" (${blocker})`] : [];
  });
}

interface BoardActions {
  addTask: (parentId: string, title: string) => string | null;
  addStory: (boardId: string, title: string, firstTask?: string) => string;
}

type BoardReplyContext = BoardContext & BoardActions;

function splitReply(prompt: Prompt, ctx: BoardReplyContext): string | null {
  const [, key, title] = /^split (\S+):\s*(.+)$/i.exec(prompt.text) ?? [];
  if (!key || !title) return null;
  const ticket = findByKey([...ctx.stories, ...ctx.tasks], key);
  if (!ticket) return `No ticket on ${scopeLabel(ctx)} has the key ${key.toUpperCase()}.`;
  const refusal = ctx.addTask(ticket.id, title);
  if (refusal) return `${refusal} Add the part in the ticket, and choose there what happens to the run.`;
  return `Added "${title.trim()}" as a part of ${ticket.key} "${ticket.title}".`;
}

function addInNewStory(title: string, ctx: BoardReplyContext): string {
  const { board } = ctx;
  if (!board || !offersNewTask(ctx)) return `There are no stories on ${scopeLabel(ctx)} yet to attach a task to.`;
  ctx.addStory(board.id, board.name, title);
  return `Added "${title}" to a new story "${board.name}" on ${scopeLabel(ctx)}.`;
}

function addTaskReply(prompt: Prompt, ctx: BoardReplyContext): string | null {
  const addMatch = /^add task:\s*(.+)$/i.exec(prompt.text);
  if (!addMatch?.[1]) return null;
  const targetStory = ctx.stories.find(({ work }) => work.kind !== 'agent');
  const title = addMatch[1].trim();
  if (!targetStory) return addInNewStory(title, ctx);
  ctx.addTask(targetStory.id, title);
  return `Added "${title}" to story "${targetStory.title}" on ${scopeLabel(ctx)}.`;
}

function nextTaskReply(prompt: Prompt, ctx: BoardReplyContext): string | null {
  if (!mentions(prompt, 'next', 'priority', 'do next')) return null;
  const nextTask = ctx.ready[0];
  if (!nextTask && ctx.todo.length > 0)
    return `No task on ${scopeLabel(ctx)} can start now. Each one waits for another task or has an agent already.`;
  if (!nextTask) {
    return ctx.doing.length > 0
      ? `No todo items left on ${scopeLabel(ctx)}. Focus on finishing "${ctx.doing[0]?.title ?? 'in-progress work'}".`
      : `All tasks on ${scopeLabel(ctx)} are done!`;
  }
  const parent = [...ctx.stories, ...ctx.tasks].find(({ id }) => id === nextTask.parentId);
  return `Next suggested task on ${scopeLabel(ctx)}: "${nextTask.title}"${parent ? ` (under "${parent.title}")` : ''}. You can drag or move it to Doing, or assign it to an agent.`;
}

function blockersReply(prompt: Prompt, ctx: BoardReplyContext): string | null {
  if (!mentions(prompt, 'blocker', 'blocked', 'stuck')) return null;
  const blockers = describeBlockers(ctx);
  if (blockers.length === 0) {
    return `No blockers found on ${scopeLabel(ctx)}.`;
  }
  return `Blockers on ${scopeLabel(ctx)} (${String(blockers.length)}): ${blockers.slice(0, 3).join('; ')}.`;
}

function summaryReply(prompt: Prompt, ctx: BoardReplyContext): string | null {
  if (!mentions(prompt, 'summary', 'summarize', 'status', 'progress')) return null;
  return `${scopeLabel(ctx)}: ${String(ctx.stories.length)} stories, ${String(ctx.todo.length)} todo, ${String(ctx.doing.length)} doing, ${String(ctx.done.length)} done.`;
}

export const offersNewTask = ({ board, stories }: BoardContext) => !board?.small || stories.length > 0;

const fallbackReply = (ctx: BoardReplyContext) =>
  `I'm watching ${scopeLabel(ctx)} (${String(ctx.todo.length)} todo · ${String(ctx.doing.length)} doing · ${String(ctx.done.length)} done). Ask me to "summarize board", suggest "next priority", ${offersNewTask(ctx) ? 'type "add task: <title>" to create a task, ' : ''}or "split <key>: <title>" to add a part to a ticket.`;

export function boardReply(prompt: string, ctx: BoardContext, actions: BoardActions): string {
  return firstReply(
    readPrompt(prompt),
    { ...ctx, ...actions },
    [splitReply, addTaskReply, nextTaskReply, blockersReply, summaryReply],
    fallbackReply,
  );
}
