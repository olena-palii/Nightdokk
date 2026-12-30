import { useMemo } from 'react';
import { relationRefusal } from '@/domain/dependencies';
import { findByKey } from '@/domain/keys';
import { newId } from '@/domain/newId';
import { patchById, updateById, withMember } from '@/domain/lists';
import { described, isTask, retyped, storyRefusal } from '@/domain/tickets';
import { NOW, TODAY } from '@/domain/today';
import type { Board, BoardTask, Story, TaskCommentKind, Ticket, TicketType } from '@/domain/types';
import type { Setter } from './setter';
import { useProjectOfTask } from './useProjectOfTask';

interface TicketSources {
  boards: readonly Board[];
  stories: readonly Story[];
  tasks: readonly BoardTask[];
  setStories: Setter<Story[]>;
  setTasks: Setter<BoardTask[]>;
}

type TicketSetters = Pick<TicketSources, 'setStories' | 'setTasks'>;

function ticketEditor({ setStories, setTasks }: TicketSetters) {
  return (id: string, change: (ticket: Ticket) => Partial<Ticket>) => {
    setStories((previous) => updateById(previous, id, (story) => ({ ...story, ...change(story) })));
    setTasks((previous) => updateById(previous, id, (task) => ({ ...task, ...change(task) })));
  };
}

function detailActions(setters: TicketSetters) {
  const edit = ticketEditor(setters);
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

function relationActions({ stories, tasks, setStories, setTasks }: Omit<TicketSources, 'boards'>) {
  const edit = ticketEditor({ setStories, setTasks });
  const tickets: readonly Ticket[] = [...stories, ...tasks];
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
    setTicketType: (id: string, type: TicketType) => {
      const ticket = known(tickets, id);
      const next = retyped(ticket, type);
      if (isTask(next)) {
        setStories((previous) => previous.filter((story) => story.id !== id));
        setTasks((previous) => (isTask(ticket) ? patchById(previous, id, next) : [...previous, next]));
      } else if (isTask(ticket)) {
        setTasks((previous) => previous.filter((task) => task.id !== id));
        setStories((previous) => [...previous, next]);
      }
    },
  };
}

function storyActions(
  { stories, tasks, setTasks }: Pick<TicketSources, 'stories' | 'tasks' | 'setTasks'>,
  projectOf: (ticket: Ticket) => string,
) {
  return {
    putInStory: (taskKey: string, storyKey: string): string | null => {
      const task = findByKey(tasks, taskKey);
      if (!task) return missing('task', taskKey);
      const story = findByKey(stories, storyKey);
      if (!story) return missing('story', storyKey);
      const refusal = storyRefusal(task, story, projectOf);
      if (refusal) return refusal;
      setTasks((previous) => patchById(previous, task.id, { storyId: story.id, boardId: story.boardId }));
      return null;
    },
    takeOutOfStory: (taskId: string) => setTasks((previous) => patchById(previous, taskId, { storyId: null })),
  };
}

export function useTickets({ boards, stories, tasks, setStories, setTasks }: TicketSources) {
  const projectOf = useProjectOfTask(boards);
  const details = useMemo(() => detailActions({ setStories, setTasks }), [setStories, setTasks]);
  const relations = useMemo(() => relationActions({ stories, tasks, setStories, setTasks }), [setStories, setTasks, stories, tasks]);
  const parents = useMemo(() => storyActions({ stories, tasks, setTasks }, projectOf), [projectOf, setTasks, stories, tasks]);
  return useMemo(() => ({ ...details, ...relations, ...parents }), [details, parents, relations]);
}
