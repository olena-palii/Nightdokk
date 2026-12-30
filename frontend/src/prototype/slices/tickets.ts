import { useMemo } from 'react';
import { partRefusal, relationRefusal } from '@/domain/dependencies';
import { findByKey } from '@/domain/keys';
import { newId } from '@/domain/newId';
import { patchById, updateById, withMember } from '@/domain/lists';
import { described, putInside } from '@/domain/tickets';
import { withoutAgent } from '@/domain/tasks';
import { ticketBook } from '@/domain/ticketBook';
import { NOW, TODAY } from '@/domain/today';
import type { Board, Run, TaskCommentKind, Ticket, TicketType } from '@/domain/types';
import type { ParentRun } from '@/store/boards';
import type { Setter } from './setter';
import { useProjectOfTask } from './useProjectOfTask';

interface TicketSources {
  runs: readonly Run[];
  cancelRun: (runId: string) => void;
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

function relationActions({ tickets, setTickets }: Omit<TicketSources, 'boards' | 'runs' | 'cancelRun'>) {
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
    allowRun: (id: string) => edit(id, ({ work }) => ({ work: work.kind === 'agent' ? { ...work, allowed: true } : work })),
    setTicketType: (id: string, type: TicketType) => edit(id, () => ({ type })),
  };
}

const runIdOf = ({ work }: Ticket) => (work.kind === 'agent' ? work.runId : '');

function split(tickets: readonly Ticket[], part: Ticket, parent: Ticket, movesRun: boolean): Ticket[] {
  const inside = putInside(tickets, part.id, parent);
  const free = { kind: 'human', column: 'backlog' } as const;
  if (!movesRun) return updateById(inside, parent.id, (ticket) => withoutAgent(ticket, free));
  return patchById(patchById(inside, parent.id, { work: free }), part.id, { work: { kind: 'agent', runId: runIdOf(parent) } });
}

function partActions({ runs, cancelRun, tickets, setTickets }: Omit<TicketSources, 'boards'>, projectOf: (ticket: Ticket) => string) {
  return {
    putInside: (key: string, parentKey: string, parentRun?: ParentRun): string | null => {
      const ticket = findByKey(tickets, key);
      if (!ticket) return missing('ticket', key);
      const parent = findByKey(tickets, parentKey);
      if (!parent) return missing('ticket', parentKey);
      const { splitRefusal, canTakeRun } = ticketBook(tickets, runs);
      const splits = splitRefusal(parent);
      const refusal = partRefusal(tickets, projectOf, ticket, parent) ?? (parentRun ? null : splits);
      if (refusal) return refusal;
      if (splits === null) {
        setTickets((previous) => putInside(previous, ticket.id, parent));
        return null;
      }
      if (parentRun === 'move' && !canTakeRun(ticket)) return `${ticket.key} cannot take the agent of ${parent.key}.`;
      if (parentRun === 'cancel') cancelRun(runIdOf(parent));
      setTickets((previous) => split(previous, ticket, parent, parentRun === 'move'));
      return null;
    },
    takeOut: (id: string) => setTickets((previous) => patchById(previous, id, { parentId: null })),
  };
}

export function useTickets({ runs, cancelRun, boards, tickets, setTickets }: TicketSources) {
  const projectOf = useProjectOfTask(boards);
  const details = useMemo(() => detailActions(setTickets), [setTickets]);
  const relations = useMemo(() => relationActions({ tickets, setTickets }), [setTickets, tickets]);
  const parents = useMemo(
    () => partActions({ runs, cancelRun, tickets, setTickets }, projectOf),
    [cancelRun, projectOf, runs, setTickets, tickets],
  );
  return useMemo(() => ({ ...details, ...relations, ...parents }), [details, parents, relations]);
}
