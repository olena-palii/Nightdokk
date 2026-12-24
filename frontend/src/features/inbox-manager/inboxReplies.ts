import type { Board, InboxItem, PrototypeProject, Story } from '@/domain/types';
import { firstReply, mentions, readPrompt, type Prompt } from '@/features/manager-chat/replyRules';

export interface InboxContext {
  inbox: readonly InboxItem[];
  projects: readonly PrototypeProject[];
  selectedProjectIds: readonly string[];
  boards: readonly Board[];
  stories: readonly Story[];
  addBoard: (projectId: string, name: string) => string;
  addStory: (boardId: string, title: string) => string;
  addTask: (storyId: string, title: string) => void;
  dismissInboxItem: (id: string) => void;
}

const TRIAGE_STORY = 'Inbox Triage';

function defaultProject(context: InboxContext): PrototypeProject | null {
  const active = context.projects.filter((project) => context.selectedProjectIds.includes(project.id));
  return active[0] ?? context.projects[0] ?? null;
}

function findTargetBoard(context: InboxContext, projectId: string | null): Board | null {
  const pid = projectId ?? defaultProject(context)?.id ?? '';
  const active = context.boards.filter((board) => !board.archived);
  return (
    active.find((board) => board.projectId === pid) ??
    active.find((board) => context.selectedProjectIds.includes(board.projectId)) ??
    active[0] ??
    null
  );
}

function storyOnBoard(context: InboxContext, board: Board): string {
  const existingStory = context.stories.find((story) => story.boardId === board.id);
  return existingStory ? existingStory.id : context.addStory(board.id, TRIAGE_STORY);
}

const CREATE_COMMANDS: Record<'board' | 'story' | 'task', RegExp> = {
  board: /^(?:create|new|add) board:\s*(.+)$/i,
  story: /^(?:create|new|add) story:\s*(.+)$/i,
  task: /^(?:create|new|add) task:\s*(.+)$/i,
};

function createCommand(prompt: Prompt, kind: 'board' | 'story' | 'task'): string | null {
  const match = CREATE_COMMANDS[kind].exec(prompt.text);
  return match?.[1] ? match[1].trim() : null;
}

function createBoardReply(prompt: Prompt, context: InboxContext): string | null {
  const name = createCommand(prompt, 'board');
  if (name === null) return null;
  const project = defaultProject(context);
  if (!project) {
    return 'Select or create a project first before creating a board.';
  }
  context.addBoard(project.id, name);
  return `Created board "${name}" in ${project.name}.`;
}

function createStoryReply(prompt: Prompt, context: InboxContext): string | null {
  const title = createCommand(prompt, 'story');
  if (title === null) return null;
  const targetBoard = findTargetBoard(context, null);
  if (targetBoard) {
    context.addStory(targetBoard.id, title);
    return `Created story "${title}" on board "${targetBoard.name}".`;
  }
  const project = defaultProject(context);
  if (!project) return 'No project available to attach a story to.';
  const newBoardId = context.addBoard(project.id, `${project.name} Board`);
  context.addStory(newBoardId, title);
  return `Created board "${project.name} Board" and story "${title}".`;
}

function createTaskReply(prompt: Prompt, context: InboxContext): string | null {
  const title = createCommand(prompt, 'task');
  if (title === null) return null;
  const targetBoard = findTargetBoard(context, null);
  if (targetBoard) {
    context.addTask(storyOnBoard(context, targetBoard), title);
    return `Created task "${title}" on "${targetBoard.name}".`;
  }
  const project = defaultProject(context);
  if (!project) return 'No project available to attach a task to.';
  const newBoardId = context.addBoard(project.id, `${project.name} Board`);
  const newStoryId = context.addStory(newBoardId, TRIAGE_STORY);
  context.addTask(newStoryId, title);
  return `Created board "${project.name} Board", story "${TRIAGE_STORY}", and task "${title}".`;
}

function triageOntoNewBoard(context: InboxContext, item: InboxItem): string {
  const pid = item.projectId ?? defaultProject(context)?.id;
  if (!pid) return 'No project available to route this inbox item.';
  const projectName = context.projects.find((p) => p.id === pid)?.name ?? pid;
  const newBoardId = context.addBoard(pid, `${projectName} Board`);
  const newStoryId = context.addStory(newBoardId, TRIAGE_STORY);
  context.addTask(newStoryId, item.text);
  context.dismissInboxItem(item.id);
  return `Triaged "${item.text}" into new board "${projectName} Board" and cleared it from inbox.`;
}

function triageReply(prompt: Prompt, context: InboxContext): string | null {
  if (!mentions(prompt, 'auto-triage', 'triage')) return null;
  const topItem = context.inbox[0];
  if (!topItem) {
    return 'Inbox is clear — nothing left to triage.';
  }
  const targetBoard = findTargetBoard(context, topItem.projectId);
  if (!targetBoard) return triageOntoNewBoard(context, topItem);
  context.addTask(storyOnBoard(context, targetBoard), topItem.text);
  context.dismissInboxItem(topItem.id);
  return `Triaged "${topItem.text}" as a task on "${targetBoard.name}" and removed it from inbox.`;
}

function suggestReply(prompt: Prompt, context: InboxContext): string | null {
  if (!mentions(prompt, 'suggest', 'next')) return null;
  const topItem = context.inbox[0];
  if (!topItem) {
    return 'Inbox is clear! Capture notes in the top bar whenever an idea comes up.';
  }
  const targetBoard = findTargetBoard(context, topItem.projectId);
  return `Top item: "${topItem.text}". Suggested destination: ${targetBoard ? `board "${targetBoard.name}"` : 'new project board'}. Click "Auto-triage top" or type "create story: ${topItem.text}".`;
}

function summaryReply(prompt: Prompt, context: InboxContext): string | null {
  if (!mentions(prompt, 'summary', 'summarize')) return null;
  if (context.inbox.length === 0) {
    return 'Inbox is empty.';
  }
  const preview = context.inbox
    .slice(0, 3)
    .map((item) => `"${item.text}"`)
    .join('; ');
  return `${String(context.inbox.length)} inbox items waiting: ${preview}.`;
}

const fallbackReply = (context: InboxContext) =>
  `I'm watching ${String(context.inbox.length)} inbox items. Ask me to "summarize inbox", "auto-triage", or type "create board: <name>", "create story: <title>", or "create task: <title>".`;

export function inboxReply(prompt: string, context: InboxContext): string {
  return firstReply(
    readPrompt(prompt),
    context,
    [createBoardReply, createStoryReply, createTaskReply, triageReply, suggestReply, summaryReply],
    fallbackReply,
  );
}
