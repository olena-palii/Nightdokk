import type { ReactNode } from 'react';
import { dependents, relatedTickets } from '@/domain/dependencies';
import { findByKey, parseKey } from '@/domain/keys';
import { runIdsOf } from '@/domain/tasks';
import { formatRoute } from '@/domain/route';
import { canCancelRun } from '@/domain/runState';
import { ticketType } from '@/domain/tickets';
import type { BoardColumn, IssueRecord, Ticket } from '@/domain/types';
import type { KeyedRow } from '@/features/item-keys/KeyedRows';
import { StatusLabel } from '@/features/task-status/StatusLabel';
import { TypeIcon } from '@/features/task-type/TypeIcon';
import { useTicketBook } from '@/features/ticket-book/useTicketBook';
import { useBoardsStore, type ParentRun } from '@/store/boards';
import { useIssuesStore } from '@/store/issues';
import { useRunsStore } from '@/store/runs';

export type OpenTicket = (id: string) => void;

interface WayToAdd {
  label: string;
  add: () => string | null;
}

export interface Relation {
  id: string;
  label: string;
  rows: readonly KeyedRow[];
  about: string;
  hint: string;
  takesTitle?: boolean;
  add?: (key: string) => string | null;
  waysToAdd?: (key: string, refusal: string) => readonly WayToAdd[];
  remove?: { label: (key: string) => string; run: (id: string) => void };
}

const unknown = (what: string, key: string) => `No ${what} has the key ${key.trim().toUpperCase()}.`;

const NEAREST_TO_DONE_FIRST: readonly BoardColumn[] = ['review', 'doing', 'ready', 'backlog', 'done'];

const byRankThenKey =
  <T extends { key: string }>(rankOf: (item: T) => number) =>
  (a: T, b: T) =>
    rankOf(a) - rankOf(b) || a.key.localeCompare(b.key, 'en', { numeric: true });

function useRows(onOpen: OpenTicket | undefined) {
  const { columnOf, isDone, partsOf } = useTicketBook();
  const statusOf = (ticket: Ticket) => {
    const inside = partsOf(ticket);
    const column = columnOf(ticket);
    if (inside.length === 0 || column === 'review' || column === 'done') {
      return { status: <StatusLabel status={column} />, done: column === 'done' };
    }
    const done = inside.filter(isDone).length;
    return {
      status: (
        <span className="relative text-style-caption">
          {`${String(done)}/${String(inside.length)}`}
          <span className="sr-only @md:not-sr-only"> done</span>
        </span>
      ),
    };
  };
  const icon = (ticket: Ticket): ReactNode => <TypeIcon type={ticketType(ticket)} />;
  const ofTicket = (ticket: Ticket): KeyedRow => ({
    id: ticket.id,
    key: ticket.key,
    title: ticket.title,
    icon: icon(ticket),
    ...statusOf(ticket),
    ...(onOpen ? { onOpen: () => onOpen(ticket.id) } : { href: formatRoute({ page: 'task', taskId: ticket.id }) }),
  });
  const ofIssue = ({ id, key, title, state }: IssueRecord): KeyedRow => ({
    id,
    key,
    title,
    status: <StatusLabel status={state} />,
    done: state === 'resolved',
    href: formatRoute({ page: 'issues', tab: 'issues', dialog: { kind: 'edit', issueId: id } }),
  });
  const ticketRank = (ticket: Ticket) => NEAREST_TO_DONE_FIRST.indexOf(columnOf(ticket));
  const issueRank = ({ state }: IssueRecord) => (state === 'open' ? 0 : 1);
  return {
    ofTickets: (tickets: readonly Ticket[]) => [...tickets].sort(byRankThenKey(ticketRank)).map(ofTicket),
    ofIssues: (found: readonly IssueRecord[]) => [...found].sort(byRankThenKey(issueRank)).map(ofIssue),
  };
}

type Rows = ReturnType<typeof useRows>;

function useWaysToSplit() {
  const { tickets, putInside, addTask } = useBoardsStore();
  const { runs } = useRunsStore();
  const { splitRefusal, canTakeRun } = useTicketBook();
  return (typed: string, parentKey: string, refusal: string): WayToAdd[] => {
    const [part, parent] = [findByKey(tickets, typed), findByKey(tickets, parentKey)];
    if (!parent || refusal !== splitRefusal(parent)) return [];
    const add = (parentRun: ParentRun) => () => (part ? putInside(part.key, parent.key, parentRun) : addTask(parent.id, typed, parentRun));
    const run = runs.find(({ id }) => parent.work.kind === 'agent' && id === parent.work.runId);
    const move: WayToAdd = { label: `Give the agent to ${part?.key ?? 'the new ticket'}`, add: add('move') };
    const label = run && canCancelRun(run) ? 'Cancel its run' : 'Split without its run';
    return [...(!part || canTakeRun(part) ? [move] : []), { label, add: add('cancel') }];
  };
}

function useParts(ticket: Ticket, { ofTickets }: Rows): Relation[] {
  const waysToSplit = useWaysToSplit();
  const { tickets, putInside, addTask, takeOut } = useBoardsStore();
  const { partsOf } = useTicketBook();
  const { key } = ticket;
  return [
    {
      id: 'part-of',
      label: 'Part of',
      about: `The ticket that ${key} belongs to.`,
      hint: 'A ticket is part of one other ticket at most. Another one replaces it.',
      rows: ofTickets(tickets.filter(({ id }) => id === ticket.parentId)),
      add: (parent) => putInside(key, parent),
      waysToAdd: (parent, refusal) => waysToSplit(key, parent, refusal),
      remove: { label: (parent) => `Take ${key} out of ${parent}`, run: () => takeOut(ticket.id) },
    },
    {
      id: 'parts',
      label: 'Parts',
      about: `What ${key} consists of.`,
      hint: `A title makes a new ticket in ${key}. A key moves that ticket here.`,
      takesTitle: true,
      rows: ofTickets(partsOf(ticket)),
      add: (part) => (parseKey(part) ? putInside(part, key) : addTask(ticket.id, part)),
      waysToAdd: (part, refusal) => waysToSplit(part, key, refusal),
      remove: { label: (part) => `Take ${part} out of ${key}`, run: takeOut },
    },
  ];
}

function useIssueRelations(task: Ticket, { ofIssues }: Rows): Relation[] {
  const { issues, linkIssueTask, unlinkIssueTask } = useIssuesStore();
  const linkIssue = (key: string) => {
    const issue = findByKey(issues, key);
    return issue ? linkIssueTask(issue.id, task.key) : unknown('issue', key);
  };
  return [
    {
      id: 'fixes',
      label: 'Fixes issue',
      about: `Solved when ${task.key} is done.`,
      hint: `The issue is solved when ${task.key} is done.`,
      rows: ofIssues(issues.filter(({ taskIds }) => taskIds.includes(task.id))),
      ...(task.type === 'bug' ? { add: linkIssue } : {}),
      remove: { label: (key) => `Unlink ${key}`, run: (id) => unlinkIssueTask(id, task.id) },
    },
    {
      id: 'found',
      label: 'Issues found',
      about: 'Issues logged while the agent worked on this task. To close one, open it.',
      hint: '',
      rows: ofIssues(issues.filter(({ runId }) => runId && runIdsOf(task).includes(runId))),
    },
  ];
}

function useDependencies(ticket: Ticket, { ofTickets }: Rows): Relation[] {
  const { tickets, addTaskDependency, removeTaskDependency } = useBoardsStore();
  const { blockersOf, isDone } = useTicketBook();
  const { key, waitsFor } = ticket;
  const ofParents = isDone(ticket) ? [] : blockersOf(ticket).filter(({ id }) => !waitsFor.includes(id));
  return [
    {
      id: 'depends-on',
      label: 'Depends on',
      about: `${key} can start when these are done.`,
      hint: `${key} can start when that ticket is done.`,
      rows: ofTickets(tickets.filter(({ id }) => waitsFor.includes(id))),
      add: (other) => addTaskDependency(ticket.id, other),
      remove: { label: (other) => `Stop waiting for ${other}`, run: (id) => removeTaskDependency(ticket.id, id) },
    },
    {
      id: 'parent-depends-on',
      label: 'Waits with its parent',
      about: `${key} is part of a ticket that depends on these, so it waits for them too.`,
      hint: '',
      rows: ofTickets(ofParents),
    },
    {
      id: 'blocks',
      label: 'Blocks',
      about: `These can start when ${key} is done.`,
      hint: `That ticket can start when ${key} is done.`,
      rows: ofTickets(dependents(ticket, tickets)),
      add: (other) => {
        const dependent = findByKey(tickets, other);
        return dependent ? addTaskDependency(dependent.id, key) : unknown('ticket', other);
      },
      remove: { label: (other) => `Stop ${other} waiting for ${key}`, run: (id) => removeTaskDependency(id, ticket.id) },
    },
  ];
}

export function useRelations(ticket: Ticket, onOpen: OpenTicket | undefined): Relation[] {
  const { tickets, relateTicket, unrelateTicket } = useBoardsStore();
  const rows = useRows(onOpen);
  const parts = useParts(ticket, rows);
  const dependencies = useDependencies(ticket, rows);
  const issues = useIssueRelations(ticket, rows);
  const related: Relation = {
    id: 'related',
    label: 'Related to',
    about: 'About the same thing. Neither waits for the other.',
    hint: 'About the same thing. Neither waits for the other.',
    rows: rows.ofTickets(relatedTickets(ticket, tickets)),
    add: (key) => relateTicket(ticket.id, key),
    remove: { label: (key) => `Remove the relation to ${key}`, run: (id) => unrelateTicket(ticket.id, id) },
  };
  return [...parts, ...dependencies, related, ...issues];
}
