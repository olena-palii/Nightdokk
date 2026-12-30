import { useMemo } from 'react';
import { circleRefusal, relationRefusal } from '@/domain/dependencies';
import { findByKey } from '@/domain/keys';
import { newId } from '@/domain/newId';
import { patchById, updateById, withMember } from '@/domain/lists';
import { described, isTask, storyRefusal } from '@/domain/tickets';
import { NOW, TODAY } from '@/domain/today';
import type { Board, TaskCommentKind, Ticket, TicketType } from '@/domain/types';
import type { Setter } from './setter';
import { useProjectOfTask } from './useProjectOfTask';

interface TicketSources {
  boards: readonly Board[];
  tickets: readonly Ticket[];
  setTickets: Setter<Ticket[]>;
}

function ticketEditor(setTickets: Setter<Ticket[]>) {
  return (id: string, change: (ticket: Ticket) => Partial<Ticket>) =>
    setTickets((previous) => updateById(previous, id, (ticket) => ({ ...ticket, ...change(ticket) })));
}

function detailActions(setTickets: Setter<Ticket[]>) {
  const edit = ticketEditor(setTickets);
  return {
    renameTicket: (id: string, title: string) => {
      const trimmed = title.trim();
      if (trimmed) edit(id, () => ({ title: trimmed }));
    },
    describeTicket: (id: string, description: string) =>
      edit(id, (ticket) => ({ versions: described(ticket, { text: description, author: 'You', at: `${TODAY} ${NOW}` }) })),
    setTicketFiles: (id: string, files: readonly File[]) => edit(id, () => ({ files })),
    addTicketComment: (id: string, kind: TaskCommentKind, text: string) => {
      const comment = { id: newId(), kind, author: 'You', text: text.trim(), createdMinAgo: 0 };
      edit(id, ({ comments = [] }) => ({ comments: [comment, ...comments] }));
    },
    removeTicketComment: (id: string, commentId: string) =>
      edit(id, ({ comments = [] }) => ({ comments: comments.filter((comment) => comment.id !== commentId) })),
    setCommentChecked: (id: string, commentId: string, checked: boolean) =>
      edit(id, ({ comments = [] }) => ({ comments: patchById(comments, commentId, { checked }) })),
  };
}

function known(tickets: readonly Ticket[], id: string): Ticket {
  const ticket = tickets.find((item) => item.id === id);
  if (!ticket) throw new Error(`Unknown ticket ${id}`);
  return ticket;
}

const missing = (what: string, key: string) => `No ${what} has the key ${key.trim().toUpperCase()}.`;

function relationActions({ tickets, setTickets }: Omit<TicketSources, 'boards'>) {
  const edit = ticketEditor(setTickets);
  return {
    relateTicket: (id: string, otherKey: string): string | null => {
      const other = findByKey(tickets, otherKey);
      if (!other) return missing('ticket', otherKey);
      const refusal = relationRefusal(known(tickets, id), other, tickets);
      if (refusal) return refusal;
      edit(id, ({ relatedTo = [] }) => ({ relatedTo: [...relatedTo, other.id] }));
      return null;
    },
    unrelateTicket: (id: string, otherId: string) => {
      edit(id, ({ relatedTo = [] }) => ({ relatedTo: withMember(relatedTo, otherId, false) }));
      edit(otherId, ({ relatedTo = [] }) => ({ relatedTo: withMember(relatedTo, id, false) }));
    },
    setTicketType: (id: string, type: TicketType) => edit(id, () => ({ type })),
  };
}

function storyActions({ tickets, setTickets }: Omit<TicketSources, 'boards'>, projectOf: (ticket: Ticket) => string) {
  return {
    putInStory: (taskKey: string, storyKey: string): string | null => {
      const task = findByKey(tickets.filter(isTask), taskKey);
      if (!task) return missing('task', taskKey);
      const story = findByKey(
        tickets.filter((ticket) => !isTask(ticket)),
        storyKey,
      );
      if (!story) return missing('story', storyKey);
      const place = { parentId: story.id, boardId: story.boardId };
      const refusal = storyRefusal(task, story, projectOf) ?? circleRefusal(patchById(tickets, task.id, place), task.id);
      if (refusal) return refusal;
      setTickets((previous) => patchById(previous, task.id, place));
      return null;
    },
    takeOutOfStory: (taskId: string) => setTickets((previous) => patchById(previous, taskId, { parentId: null })),
  };
}

export function useTickets({ boards, tickets, setTickets }: TicketSources) {
  const projectOf = useProjectOfTask(boards);
  const details = useMemo(() => detailActions(setTickets), [setTickets]);
  const relations = useMemo(() => relationActions({ tickets, setTickets }), [setTickets, tickets]);
  const parents = useMemo(() => storyActions({ tickets, setTickets }, projectOf), [projectOf, setTickets, tickets]);
  return useMemo(() => ({ ...details, ...relations, ...parents }), [details, parents, relations]);
}
