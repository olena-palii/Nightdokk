import type { BoardColumn, BoardTask, Run } from '@/domain/types';
import { isStartColumn } from '@/domain/tasks';
import type { TicketBook } from '@/domain/ticketBook';
import { inWorkOrder } from '@/domain/workPlan';

export interface PlanItem {
  task: BoardTask;
  run: Run | null;
  column: BoardColumn;
  waitsFor: readonly string[];
  blocksCount: number;
  otherBoard?: string;
  onOpenRun: (runId: string) => void;
  onOpenDetails: () => void;
}

export interface PlanCell<T> {
  item: T;
  row: number;
}

export interface PlanColumn<T> {
  step: number;
  cells: PlanCell<T>[];
}

export interface StepPlan<T> {
  columns: PlanColumn<T>[];
  readyRow: number;
  links: { from: string; to: string; adjacent: boolean }[];
}

type Placed = Pick<PlanItem, 'task' | 'column'>;

export function buildStepPlan<T extends Placed>(
  items: readonly T[],
  steps: ReadonlyMap<string, number>,
  book: Pick<TicketBook, 'blocksCount'>,
): StepPlan<T> {
  const open = inWorkOrder(
    items.filter(({ column }) => column !== 'done'),
    ({ task }) => task,
    book,
  );
  const stepOf = ({ task }: Placed) => steps.get(task.id) ?? 1;
  const first = open.filter((item) => stepOf(item) === 1);
  const now = first.filter(({ column }) => !isStartColumn(column));
  const ready = first.filter(({ column }) => isStartColumn(column));
  const rows = new Map<string, number>();
  const columns: PlanColumn<T>[] = [];
  const columnOf = new Map<string, number>();

  const put = (step: number, ordered: readonly { item: T; wanted: number }[]) => {
    if (ordered.length === 0) return;
    const taken = new Set<number>();
    const cells = ordered.map(({ item, wanted }) => {
      let row = wanted;
      while (taken.has(row)) row += 1;
      taken.add(row);
      rows.set(item.task.id, row);
      columnOf.set(item.task.id, columns.length);
      return { item, row };
    });
    columns.push({ step, cells });
  };

  put(
    1,
    [...now, ...ready].map((item, wanted) => ({ item, wanted })),
  );
  const wantedRow = ({ task }: Placed): number => {
    const known = task.waitsFor.filter((id) => rows.has(id));
    const latest = Math.max(-1, ...known.map((id) => columnOf.get(id) ?? -1));
    return Math.min(...known.filter((id) => columnOf.get(id) === latest).map((id) => rows.get(id) ?? 0), Number.MAX_SAFE_INTEGER);
  };
  const later = [...new Set(open.map(stepOf))].filter((step) => step > 1).sort((a, b) => a - b);
  for (const step of later) {
    const waiting = open.filter((item) => stepOf(item) === step);
    put(
      step,
      waiting
        .map((item) => ({ item, wanted: wantedRow(item) }))
        .map(({ item, wanted }) => ({ item, wanted: wanted === Number.MAX_SAFE_INTEGER ? 0 : wanted }))
        .sort((a, b) => a.wanted - b.wanted),
    );
  }
  const links = open.flatMap(({ task }) =>
    task.waitsFor.flatMap((from) => {
      const [start, end] = [columnOf.get(from), columnOf.get(task.id)];
      return start === undefined || end === undefined || start >= end ? [] : [{ from, to: task.id, adjacent: end - start === 1 }];
    }),
  );
  return { columns, readyRow: now.length, links };
}

type Links = StepPlan<unknown>['links'];

export function pathTo(id: string, links: Links): ReadonlySet<string> {
  const path = new Set([id]);
  for (const task of path) links.filter(({ to }) => to === task).forEach(({ from }) => path.add(from));
  return path;
}

export function pathFrom(id: string, links: Links): ReadonlySet<string> {
  return pathTo(
    id,
    links.map(({ from, to, adjacent }) => ({ from: to, to: from, adjacent })),
  );
}
