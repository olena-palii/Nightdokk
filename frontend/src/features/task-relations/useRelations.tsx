import type { ReactNode } from 'react';
import { dependents, relatedTickets } from '@/domain/dependencies';
import { findByKey } from '@/domain/keys';
import { formatRoute } from '@/domain/route';
import { boardColumn } from '@/domain/tasks';
import { isTask, ticketType } from '@/domain/tickets';
import type { BoardColumn, BoardTask, IssueRecord, Story, Ticket } from '@/domain/types';
import type { KeyedRow } from '@/features/item-keys/KeyedRows';
import { StatusLabel } from '@/features/task-status/StatusLabel';
import { TypeIcon } from '@/features/task-type/TypeIcon';
import { useBoardsStore } from '@/store/boards';
import { useIssuesStore } from '@/store/issues';
import { useRunsStore } from '@/store/runs';

export type OpenTicket = (id: string) => void;

export interface Relation {
  id: string;
  label: string;
  rows: readonly KeyedRow[];
  about: string;
  hint: string;
  add?: (key: string) => string | null;
  remove?: { label: (key: string) => string; run: (id: string) => void };
}

const unknown = (what: string, key: string) => `No ${what} has the key ${key.trim().toUpperCase()}.`;

const NEAREST_TO_DONE_FIRST: readonly BoardColumn[] = ['review', 'doing', 'ready', 'backlog', 'done'];

const byRankThenKey =
  <T extends { key: string }>(rankOf: (item: T) => number) =>
  (a: T, b: T) =>
    rankOf(a) - rankOf(b) || a.key.localeCompare(b.key, 'en', { numeric: true });

function useRows(onOpen: OpenTicket | undefined) {
  const { tasks } = useBoardsStore();
  const { runs } = useRunsStore();
  const runsById = new Map(runs.map((run) => [run.id, run]));
  const tasksById = new Map(tasks.map((task) => [task.id, task]));
  const columnOf = (task: BoardTask) => boardColumn(task, tasksById, runsById);
  const statusOf = (ticket: Ticket) => {
    if (isTask(ticket)) {
      const column = columnOf(ticket);
      return { status: <StatusLabel status={column} />, done: column === 'done' };
    }
    const inside = tasks.filter(({ storyId }) => storyId === ticket.id);
    const done = inside.filter((task) => columnOf(task) === 'done').length;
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
  const ticketRank = (ticket: Ticket) => (isTask(ticket) ? NEAREST_TO_DONE_FIRST.indexOf(columnOf(ticket)) : -1);
  const issueRank = ({ state }: IssueRecord) => (state === 'open' ? 0 : 1);
  return {
    ofTickets: (tickets: readonly Ticket[]) => [...tickets].sort(byRankThenKey(ticketRank)).map(ofTicket),
    ofIssues: (found: readonly IssueRecord[]) => [...found].sort(byRankThenKey(issueRank)).map(ofIssue),
  };
}

type Rows = ReturnType<typeof useRows>;

function useTaskOnlyRelations({ ofTickets, ofIssues }: Rows) {
  const { tasks, stories, addTaskDependency, removeTaskDependency, putInStory, takeOutOfStory } = useBoardsStore();
  const { issues, linkIssueTask, unlinkIssueTask } = useIssuesStore();

  const order = (task: BoardTask): Relation[] => [
    {
      id: 'part-of',
      label: 'Part of',
      about: `The story that ${task.key} belongs to.`,
      hint: 'A task is in one story at most. Another story replaces it.',
      rows: ofTickets(stories.filter(({ id }) => id === task.storyId)),
      add: (key) => putInStory(task.key, key),
      remove: { label: (key) => `Take ${task.key} out of ${key}`, run: () => takeOutOfStory(task.id) },
    },
    {
      id: 'depends-on',
      label: 'Depends on',
      about: `${task.key} can start when these are done.`,
      hint: `${task.key} can start when that task is done.`,
      rows: ofTickets(tasks.filter(({ id }) => task.waitsFor.includes(id))),
      add: (key) => addTaskDependency(task.id, key),
      remove: { label: (key) => `Stop waiting for ${key}`, run: (id) => removeTaskDependency(task.id, id) },
    },
    {
      id: 'blocks',
      label: 'Blocks',
      about: `These can start when ${task.key} is done.`,
      hint: `That task can start when ${task.key} is done.`,
      rows: ofTickets(dependents(task, tasks)),
      add: (key) => {
        const dependent = findByKey(tasks, key);
        return dependent ? addTaskDependency(dependent.id, task.key) : unknown('task', key);
      },
      remove: { label: (key) => `Stop ${key} waiting for ${task.key}`, run: (id) => removeTaskDependency(id, task.id) },
    },
  ];

  const problems = (task: BoardTask): Relation[] => {
    const { work } = task;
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
        rows: work.kind === 'agent' ? ofIssues(issues.filter(({ runId }) => runId === work.runId)) : [],
      },
    ];
  };
  return { order, problems };
}

export function useRelations(ticket: BoardTask | Story, onOpen: OpenTicket | undefined): Relation[] {
  const { tasks, stories, relateTicket, unrelateTicket, putInStory, takeOutOfStory } = useBoardsStore();
  const rows = useRows(onOpen);
  const { order, problems } = useTaskOnlyRelations(rows);
  const related: Relation = {
    id: 'related',
    label: 'Related to',
    about: 'About the same thing. Neither waits for the other.',
    hint: 'About the same thing. Neither waits for the other.',
    rows: rows.ofTickets(relatedTickets(ticket, [...stories, ...tasks])),
    add: (key) => relateTicket(ticket.id, key),
    remove: { label: (key) => `Remove the relation to ${key}`, run: (id) => unrelateTicket(ticket.id, id) },
  };
  if (isTask(ticket)) return [...order(ticket), related, ...problems(ticket)];
  return [
    {
      id: 'tasks',
      label: 'Tasks',
      about: `What ${ticket.key} consists of.`,
      hint: `Puts that task in ${ticket.key}, also when it is in another story now.`,
      rows: rows.ofTickets(tasks.filter(({ storyId }) => storyId === ticket.id)),
      add: (key) => putInStory(key, ticket.key),
      remove: { label: (key) => `Take ${key} out of ${ticket.key}`, run: takeOutOfStory },
    },
    related,
  ];
}
