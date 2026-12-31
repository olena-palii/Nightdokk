import { useMemo } from 'react';
import { partRefusal, relationRefusal } from '@/domain/dependencies';
import { findByKey } from '@/domain/keys';
import { newId } from '@/domain/newId';
import { patchById, updateById, withMember } from '@/domain/lists';
import { described, newTicket, putInside } from '@/domain/tickets';
import { withoutAgent } from '@/domain/tasks';
import type { Priority } from '@/domain/priority';
import { canCancelRun } from '@/domain/runState';
import { ticketBook } from '@/domain/ticketBook';
import { NOW, TODAY } from '@/domain/today';
import type { Board, Run, TaskCommentKind, Ticket, TicketType } from '@/domain/types';
import type { ParentRun } from '@/store/boards';
import type { RunsStore } from '@/store/runs';
import type { Setter } from './setter';
import { useProjectOfTask } from './useProjectOfTask';

interface TicketSources {
  runs: readonly Run[];
  cancelRun: RunsStore['cancelRun'];
  messageRun: RunsStore['messageRun'];
  nextKey: (projectId: string) => string;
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
    setTaskPriority: (id: string, priority: Priority | null) => edit(id, () => ({ priority })),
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

function relationActions({ tickets, setTickets }: Pick<TicketSources, 'tickets' | 'setTickets'>) {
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

type PartSources = Omit<TicketSources, 'boards'> & { projectOf: (ticket: Ticket) => string };

const workLeft = (part: Ticket, parent: Ticket) =>
  `Work only on ${part.key} "${part.title}" from now on. It is a part of ${parent.key}, and the rest of ${parent.key} is not your work any more.`;

function partActions({ runs, cancelRun, messageRun, nextKey, tickets, setTickets, projectOf }: PartSources) {
  const addPart = (part: Ticket, parent: Ticket, parentRun?: ParentRun): string | null => {
    const withPart = (previous: readonly Ticket[]) => (previous.some(({ id }) => id === part.id) ? previous : [...previous, part]);
    const { splitRefusal, canTakeRun } = ticketBook(tickets, runs);
    const refusal = splitRefusal(parent);
    if (refusal === null) {
      setTickets((previous) => putInside(withPart(previous), part.id, parent));
      return null;
    }
    if (!parentRun) return refusal;
    if (parentRun === 'move' && !canTakeRun(part)) return `${part.key} cannot take the agent of ${parent.key}.`;
    const run = runs.find(({ id }) => id === runIdOf(parent));
    if (parentRun === 'cancel') cancelRun(runIdOf(parent));
    else if (run && canCancelRun(run)) messageRun(run.id, workLeft(part, parent), [], false);
    setTickets((previous) => split(withPart(previous), part, parent, parentRun === 'move'));
    return null;
  };

  return {
    addTask: (parentId: string, title: string, parentRun?: ParentRun): string | null => {
      const trimmed = title.trim();
      if (!trimmed) return null;
      const parent = known(tickets, parentId);
      const refusal = parentRun ? null : ticketBook(tickets, runs).splitRefusal(parent);
      if (refusal) return refusal;
      const key = nextKey(projectOf(parent));
      return addPart(newTicket({ id: `tsk-${newId()}`, key, boardId: parent.boardId, parentId, title: trimmed }), parent, parentRun);
    },
    putInside: (key: string, parentKey: string, parentRun?: ParentRun): string | null => {
      const ticket = findByKey(tickets, key);
      if (!ticket) return missing('ticket', key);
      const parent = findByKey(tickets, parentKey);
      if (!parent) return missing('ticket', parentKey);
      return partRefusal(tickets, projectOf, ticket, parent) ?? addPart(ticket, parent, parentRun);
    },
    takeOut: (id: string) => setTickets((previous) => patchById(previous, id, { parentId: null })),
  };
}

export function useTickets({ runs, cancelRun, messageRun, nextKey, boards, tickets, setTickets }: TicketSources) {
  const projectOf = useProjectOfTask(boards);
  const details = useMemo(() => detailActions(setTickets), [setTickets]);
  const relations = useMemo(() => relationActions({ tickets, setTickets }), [setTickets, tickets]);
  const parents = useMemo(
    () => partActions({ runs, cancelRun, messageRun, nextKey, tickets, setTickets, projectOf }),
    [cancelRun, messageRun, nextKey, projectOf, runs, setTickets, tickets],
  );
  return useMemo(() => ({ ...details, ...relations, ...parents }), [details, parents, relations]);
}
