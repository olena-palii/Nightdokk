import { isReadyForYou, isRequest } from '@/domain/attention';
import { runStatus } from '@/domain/format';
import type { Manager } from '@/domain/managers';
import { taskRun } from '@/domain/tasks';
import type { TicketBook } from '@/domain/ticketBook';
import { isTask, isWontDo } from '@/domain/tickets';
import type { Board, BoardTask, Run, Ticket } from '@/domain/types';
import { doneLongAgo } from '@/features/board-layouts/olderDone';

export type HomeTarget =
  | { kind: 'task'; taskId: string }
  | { kind: 'run'; runId: string; tab: 'chat' | 'report' }
  | { kind: 'design'; designId: string }
  | { kind: 'questions'; managerId: string };

export interface HomeItem {
  id: string;
  title: string;
  manager?: Manager;
  note?: string;
  open: HomeTarget;
  action?: { label: 'Answer' | 'Review' | 'Read'; target: HomeTarget };
}

export interface HomeLists {
  needsYou: readonly HomeItem[];
  working: readonly HomeItem[];
  done: readonly HomeItem[];
}

export interface HomeSources {
  boards: readonly Board[];
  tickets: readonly Ticket[];
  runs: readonly Run[];
  managers: readonly Manager[];
  book: TicketBook;
  seenDone: ReadonlySet<string>;
}

interface TaskOnHome {
  list: keyof HomeLists;
  phrase?: string;
  action?: HomeItem['action'];
}

const READY = 'ready for your review';

const phraseOf = (run: Run) => runStatus(run).label.toLowerCase().replace('needs you · ', '');

function agentTask(run: Run, column: string): TaskOnHome | null {
  if (run.archived) return null;
  if (isRequest(run)) {
    const target: HomeTarget = { kind: 'run', runId: run.id, tab: 'chat' };
    return { list: 'needsYou', phrase: phraseOf(run), action: { label: 'Answer', target } };
  }
  if (isReadyForYou(run) || (column === 'review' && run.status.state === 'completed')) {
    return { list: 'needsYou', phrase: READY, action: { label: 'Review', target: { kind: 'run', runId: run.id, tab: 'report' } } };
  }
  if (column === 'review') return { list: 'working', phrase: 'in review' };
  if (column !== 'doing') return null;
  return { list: 'working', phrase: run.status.state === 'running' ? 'an agent works on it' : phraseOf(run) };
}

function ownTask(column: string, open: HomeTarget): TaskOnHome | null {
  if (column === 'review') return { list: 'needsYou', phrase: READY, action: { label: 'Review', target: open } };
  return column === 'doing' ? { list: 'working', phrase: 'in progress' } : null;
}

const doneMark = ({ id, history = [] }: BoardTask) => `${id}:${String(history.filter(({ to }) => to === 'done').length)}`;

function placeOf(task: BoardTask, { book, runs, seenDone }: HomeSources, open: HomeTarget): TaskOnHome | null {
  const column = book.columnOf(task);
  if (column === 'done') {
    const old = isWontDo(task) || doneLongAgo(task) || seenDone.has(doneMark(task));
    return old ? null : { list: 'done' };
  }
  const run = taskRun(task, new Map(runs.map((item) => [item.id, item])));
  return run ? agentTask(run, column) : ownTask(column, open);
}

const isBoardTask = (ticket: Ticket): ticket is BoardTask => isTask(ticket);

function taskItems(board: Board, sources: HomeSources): (HomeItem & { list: keyof HomeLists })[] {
  const manager = board.small ? undefined : sources.managers.find((item) => item.boardId === board.id && !item.archivedOn);
  return sources.tickets
    .filter(isBoardTask)
    .filter((task) => task.boardId === board.id && sources.book.partsOf(task).length === 0)
    .flatMap((task) => {
      const open: HomeTarget = { kind: 'task', taskId: task.id };
      const place = placeOf(task, sources, open);
      if (!place) return [];
      const where = [board.name, place.phrase].filter(Boolean).join(' · ');
      const note = manager ? undefined : where;
      const id = place.list === 'done' ? doneMark(task) : task.id;
      return [{ id, title: task.title, manager, note, open, list: place.list, action: place.action }];
    });
}

function parentsToReview(board: Board, { tickets, book }: HomeSources): HomeItem[] {
  return tickets
    .filter((ticket) => ticket.boardId === board.id && book.partsOf(ticket).length > 0 && book.columnOf(ticket) === 'review')
    .map((ticket) => {
      const open: HomeTarget = { kind: 'task', taskId: ticket.id };
      return { id: ticket.id, title: ticket.title, note: `${board.name} · ${READY}`, open, action: { label: 'Review', target: open } };
    });
}

function questionItems(projectBoards: readonly Board[], { managers }: HomeSources): HomeItem[] {
  return managers
    .filter((manager) => !manager.archivedOn && manager.questions.length > 0)
    .filter(({ boardId }) => projectBoards.some(({ id }) => id === boardId))
    .map((manager) => {
      const open: HomeTarget = { kind: 'questions', managerId: manager.id };
      const count = manager.questions.length;
      const title = count === 1 ? (manager.questions[0]?.question ?? '') : `${String(count)} questions for you`;
      return { id: `questions-${manager.id}`, title, manager, open, action: { label: 'Answer', target: open } };
    });
}

export function homeLists(projectId: string | null, sources: HomeSources): HomeLists {
  const boards = sources.boards.filter((board) => board.projectId === projectId && !board.archived);
  const items = boards.flatMap((board) => taskItems(board, sources));
  const inList = (list: keyof HomeLists) => items.filter((item) => item.list === list);
  const parents = boards.flatMap((board) => parentsToReview(board, sources));
  return {
    needsYou: [...questionItems(boards, sources), ...parents, ...inList('needsYou')],
    working: inList('working'),
    done: inList('done'),
  };
}
