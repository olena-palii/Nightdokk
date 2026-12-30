import type { BoardTask, DescriptionVersion, Story, Ticket, TicketType } from './types';

export const TITLE_MAX = 200;

export function isTask(ticket: Ticket): ticket is BoardTask {
  return 'work' in ticket;
}

export function ticketType(ticket: Ticket): TicketType {
  return isTask(ticket) ? (ticket.type ?? 'task') : 'story';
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
