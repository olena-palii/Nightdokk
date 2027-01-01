import { isReadyForYou } from '@/domain/attention';
import type { Manager } from '@/domain/managers';
import type { HomeDetail } from '@/domain/route';
import { taskRun } from '@/domain/tasks';
import type { TicketBook } from '@/domain/ticketBook';
import { isTask, isWontDo } from '@/domain/tickets';
import type { Board, BoardTask, Run, Ticket } from '@/domain/types';
import { doneLongAgo } from '@/features/board-layouts/olderDone';

export type HomeTarget = HomeDetail | { kind: 'task'; taskId: string } | { kind: 'design'; designId: string };

export interface NeedsYouItem {
  id: string;
  kind: 'design' | 'questions' | 'result';
  title: string;
  manager: Manager;
  target: HomeTarget;
}

export interface HomeTask {
  id: string;
  title: string;
  target: HomeTarget;
}

export interface ManagerTasks {
  manager: Manager;
  small: boolean;
  tasks: readonly HomeTask[];
}

export interface HomeLists {
  needsYou: readonly NeedsYouItem[];
  done: readonly ManagerTasks[];
  working: readonly ManagerTasks[];
}

export interface HomeSources {
  boards: readonly Board[];
  tickets: readonly Ticket[];
  runs: readonly Run[];
  managers: readonly Manager[];
  lead: Manager;
  book: TicketBook;
  seenDone: ReadonlySet<string>;
}

interface Placed {
  list: 'needsYou' | 'done' | 'working';
  task: HomeTask;
  board: Board;
}

export const managerOfBoard = ({ id, small }: Board, { managers, lead }: Pick<HomeSources, 'managers' | 'lead'>): Manager =>
  (small ? undefined : managers.find((item) => item.boardId === id && !item.archivedOn)) ?? lead;

const doneMark = ({ id, history = [] }: BoardTask) => `${id}:${String(history.filter(({ to }) => to === 'done').length)}`;

type Item = Omit<Placed, 'board'>;

const item = (list: Placed['list'], { id, title }: BoardTask, target: HomeTarget): Item => ({ list, task: { id, title, target } });

const reportOf = (run: Run): HomeTarget => ({ kind: 'report', runId: run.id });

function finished(task: BoardTask, run: Run | null | undefined, seenDone: ReadonlySet<string>): Item | null {
  const mark = doneMark(task);
  if (!run || isWontDo(task) || doneLongAgo(task) || seenDone.has(mark)) return null;
  return item('done', { ...task, id: mark }, reportOf(run));
}

function placeOf(task: BoardTask, run: Run | null | undefined, { book, seenDone }: HomeSources): Item | null {
  const column = book.columnOf(task);
  if (run?.archived) return null;
  if (column === 'done') return finished(task, run, seenDone);
  if (run?.status.state === 'completed' && isReadyForYou(run)) return item('needsYou', task, reportOf(run));
  return column === 'doing' || column === 'review' ? item('working', task, { kind: 'task', taskId: task.id }) : null;
}

const isBoardTask = (ticket: Ticket): ticket is BoardTask => isTask(ticket);

function placedTasks(board: Board, sources: HomeSources): Placed[] {
  const runs = new Map(sources.runs.map((run) => [run.id, run]));
  return sources.tickets
    .filter(isBoardTask)
    .filter((task) => task.boardId === board.id && sources.book.partsOf(task).length === 0)
    .flatMap((task) => {
      const placed = placeOf(task, taskRun(task, runs), sources);
      return placed ? [{ ...placed, board }] : [];
    });
}

function byManager(placed: readonly Placed[], sources: HomeSources): ManagerTasks[] {
  const groups = new Map<string, { manager: Manager; small: boolean; tasks: HomeTask[] }>();
  for (const { task, board } of placed) {
    const manager = managerOfBoard(board, sources);
    const group = groups.get(manager.id) ?? { manager, small: true, tasks: [] };
    group.small &&= board.small === true;
    group.tasks.push(task);
    groups.set(manager.id, group);
  }
  return [...groups.values()].sort((one, other) => Number(one.manager.lead ?? false) - Number(other.manager.lead ?? false));
}

function questionItems(projectBoards: readonly Board[], { managers, lead }: HomeSources): NeedsYouItem[] {
  const ofBoards = managers.filter(({ archivedOn, boardId }) => !archivedOn && projectBoards.some(({ id }) => id === boardId));
  return [...ofBoards, lead]
    .filter((manager) => manager.questions.length > 0)
    .map((manager) => {
      const count = manager.questions.length;
      const title = count === 1 ? (manager.questions[0]?.question ?? '') : `${String(count)} questions`;
      return {
        id: `questions-${manager.id}`,
        kind: 'questions',
        title,
        manager,
        target: { kind: 'questions', managerId: manager.id },
      };
    });
}

export function homeLists(sources: HomeSources): HomeLists {
  const boards = sources.boards.filter((board) => board.projectId === sources.lead.projectId && !board.archived);
  const placed = boards.flatMap((board) => placedTasks(board, sources));
  const inList = (list: Placed['list']) => placed.filter((item) => item.list === list);
  const results: NeedsYouItem[] = inList('needsYou').map(({ task, board }) => ({
    ...task,
    kind: 'result',
    manager: managerOfBoard(board, sources),
  }));
  return {
    needsYou: [...questionItems(boards, sources), ...results],
    done: byManager(inList('done'), sources),
    working: byManager(inList('working'), sources),
  };
}
