import type { BoardTask, Story, Ticket, TicketType } from './types';

export const TITLE_MAX = 200;

export function isTask(ticket: Ticket): ticket is BoardTask {
  return 'work' in ticket;
}

export function ticketType(ticket: Ticket): TicketType {
  return isTask(ticket) ? (ticket.type ?? 'task') : 'story';
}

export function storyRefusal(task: BoardTask, story: Story, projectOf: (ticket: Ticket) => string): string | null {
  if (task.storyId === story.id) return `${task.key} is already part of ${story.key}.`;
  return projectOf(task) === projectOf(story) ? null : `${story.key} is in another project than ${task.key}.`;
}
