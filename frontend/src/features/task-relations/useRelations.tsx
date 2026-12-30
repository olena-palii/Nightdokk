import type { ReactNode } from 'react';
import { dependents, relatedTickets } from '@/domain/dependencies';
import { findByKey } from '@/domain/keys';
import { formatRoute } from '@/domain/route';
import { taskColumn } from '@/domain/tasks';
import { isTask, ticketType } from '@/domain/tickets';
import type { BoardTask, IssueRecord, Story, Ticket } from '@/domain/types';
import type { KeyedRow } from '@/features/item-keys/KeyedRows';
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

function useRows(onOpen: OpenTicket | undefined) {
  const { tasks } = useBoardsStore();
  const { runs } = useRunsStore();
  const runsById = new Map(runs.map((run) => [run.id, run]));
  const isDone = (task: BoardTask) => taskColumn(task, runsById) === 'done';
  const noteOf = (ticket: Ticket): string => {
    if (isTask(ticket)) return isDone(ticket) ? 'done' : 'not done';
    const inside = tasks.filter(({ storyId }) => storyId === ticket.id);
    return `${String(inside.filter(isDone).length)}/${String(inside.length)} done`;
  };
  const icon = (ticket: Ticket): ReactNode => <TypeIcon type={ticketType(ticket)} />;
  const ofTicket = (ticket: Ticket): KeyedRow => ({
    id: ticket.id,
    key: ticket.key,
    title: ticket.title,
    icon: icon(ticket),
    note: noteOf(ticket),
    ...(onOpen ? { onOpen: () => onOpen(ticket.id) } : { href: formatRoute({ page: 'task', taskId: ticket.id }) }),
  });
  const ofIssue = ({ id, key, title, state }: IssueRecord): KeyedRow => ({
    id,
    key,
    title,
    note: state,
    href: formatRoute({ page: 'issues', tab: 'issues', dialog: { kind: 'edit', issueId: id } }),
  });
  return { ofTicket, ofIssue };
}

type Rows = ReturnType<typeof useRows>;

function useTaskOnlyRelations({ ofTicket, ofIssue }: Rows) {
  const { tasks, stories, addTaskDependency, removeTaskDependency, putInStory, takeOutOfStory } = useBoardsStore();
  const { issues, linkIssueTask, unlinkIssueTask } = useIssuesStore();

  const order = (task: BoardTask): Relation[] => [
    {
      id: 'part-of',
      label: 'Part of',
      about: `The story that ${task.key} belongs to.`,
      hint: 'A task is in one story at most. Another story replaces it.',
      rows: stories.filter(({ id }) => id === task.storyId).map(ofTicket),
      add: (key) => putInStory(task.key, key),
      remove: { label: (key) => `Take ${task.key} out of ${key}`, run: () => takeOutOfStory(task.id) },
    },
    {
      id: 'depends-on',
      label: 'Depends on',
      about: `${task.key} can start when these are done.`,
      hint: `${task.key} can start when that task is done.`,
      rows: tasks.filter(({ id }) => task.waitsFor.includes(id)).map(ofTicket),
      add: (key) => addTaskDependency(task.id, key),
      remove: { label: (key) => `Stop waiting for ${key}`, run: (id) => removeTaskDependency(task.id, id) },
    },
    {
      id: 'blocks',
      label: 'Blocks',
      about: `These can start when ${task.key} is done.`,
      hint: `That task can start when ${task.key} is done.`,
      rows: dependents(task, tasks).map(ofTicket),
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
        rows: issues.filter(({ taskIds }) => taskIds.includes(task.id)).map(ofIssue),
        ...(task.type === 'bug' ? { add: linkIssue } : {}),
        remove: { label: (key) => `Unlink ${key}`, run: (id) => unlinkIssueTask(id, task.id) },
      },
      {
        id: 'found',
        label: 'Issues found',
        about: 'What came up while the agent worked on this task.',
        hint: '',
        rows: work.kind === 'agent' ? issues.filter(({ runId }) => runId === work.runId).map(ofIssue) : [],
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
    rows: relatedTickets(ticket, [...stories, ...tasks]).map(rows.ofTicket),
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
      rows: tasks.filter(({ storyId }) => storyId === ticket.id).map(rows.ofTicket),
      add: (key) => putInStory(key, ticket.key),
      remove: { label: (key) => `Take ${key} out of ${ticket.key}`, run: takeOutOfStory },
    },
    related,
  ];
}
