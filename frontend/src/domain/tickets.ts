import { dependents } from './dependencies';
import { taskTypes, type BoardTask, type DescriptionVersion, type Story, type Ticket, type TicketType } from './types';

export const TITLE_MAX = 200;

export function isTask(ticket: Ticket): ticket is BoardTask {
  return 'work' in ticket;
}

export function ticketType(ticket: Ticket): TicketType {
  return isTask(ticket) ? (ticket.type ?? 'task') : 'story';
}

interface TicketLinks {
  tasks: readonly BoardTask[];
  stories: readonly Story[];
  issueLinked: boolean;
}

function toStoryRefusal(task: BoardTask, { tasks, stories, issueLinked }: TicketLinks): string | null {
  const story = stories.find(({ id }) => id === task.storyId);
  if (story) return `${task.key} is part of ${story.key}. Take it out of that story first.`;
  if (task.work.kind === 'agent') return `An agent works on ${task.key}, so it stays a task.`;
  if (task.work.kind === 'to_start') return `${task.key} is assigned to an agent. Assign it to yourself first.`;
  if (task.waitsFor.length > 0 || dependents(task, tasks).length > 0) {
    return `Only tasks wait for each other. Remove what ${task.key} depends on and blocks first.`;
  }
  return issueLinked ? `${task.key} fixes an issue. Unlink the issue first.` : null;
}

export function typeRefusal(ticket: Ticket, type: TicketType, links: TicketLinks): string | null {
  if (isTask(ticket)) return type === 'story' ? toStoryRefusal(ticket, links) : null;
  const inside = links.tasks.filter(({ storyId }) => storyId === ticket.id).length;
  if (type === 'story' || inside === 0) return null;
  return `${ticket.key} has ${String(inside)} ${inside === 1 ? 'task' : 'tasks'}. Take them out of the story first.`;
}

export function possibleTypes(ticket: Ticket, links: TicketLinks): TicketType[] {
  return [...taskTypes, 'story' as const].filter((type) => typeRefusal(ticket, type, links) === null);
}

export function descriptionOf({ versions = [] }: Pick<Ticket, 'versions'>): string {
  return versions.at(-1)?.text ?? '';
}

export function described(ticket: Pick<Ticket, 'versions'>, version: DescriptionVersion): readonly DescriptionVersion[] {
  const text = version.text.trim();
  const { versions = [] } = ticket;
  return text === descriptionOf(ticket) ? versions : [...versions, { ...version, text }];
}

export function storyRefusal(task: BoardTask, story: Story, projectOf: (ticket: Ticket) => string): string | null {
  if (task.storyId === story.id) return `${task.key} is already part of ${story.key}.`;
  return projectOf(task) === projectOf(story) ? null : `${story.key} is in another project than ${task.key}.`;
}

export function retyped(ticket: Ticket, type: TicketType): BoardTask | Story {
  const { id, key, boardId, title, versions, files, images, comments, relatedTo } = ticket;
  const shared = Object.fromEntries(
    Object.entries({ id, key, boardId, title, versions, files, images, comments, relatedTo }).filter(([, value]) => value !== undefined),
  ) as unknown as Ticket;
  if (type === 'story') return shared;
  if (isTask(ticket)) return { ...ticket, type };
  return { ...shared, type, storyId: null, work: { kind: 'human', column: 'backlog' }, priority: null, waitsFor: [] };
}
