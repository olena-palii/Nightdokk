import type { BoardColumn, BoardTask, Run } from '@/domain/types';
import { byPriority } from '@/domain/priority';
import { isStartColumn } from '@/domain/tasks';

export interface PlanItem {
  task: BoardTask;
  run: Run | null;
  column: BoardColumn;
  waitsFor: readonly string[];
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

export function plannedSteps(tasks: readonly BoardTask[], columnOf: (task: BoardTask) => BoardColumn): Map<string, number> {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const steps = new Map<string, number>();
  const stepOf = (id: string): number => {
    const known = steps.get(id);
    if (known !== undefined) return known;
    const task = byId.get(id);
    if (!task) throw new Error(`Unknown task ${id}`);
    const column = columnOf(task);
    if (column === 'done') return 0;
    if (!isStartColumn(column)) return 1;
    steps.set(id, 1);
    const step = 1 + Math.max(0, ...task.waitsFor.map(stepOf));
    steps.set(id, step);
    return step;
  };
  tasks.filter((task) => isStartColumn(columnOf(task))).forEach(({ id }) => stepOf(id));
  return steps;
}

type Placed = Pick<PlanItem, 'task' | 'column'>;

function firstColumn<T extends Placed>(items: readonly T[], blockers: ReadonlySet<string>): T[] {
  const byId = new Map(items.map((item) => [item.task.id, item]));
  const ordered = byPriority(items.map(({ task }) => task)).flatMap(({ id }) => byId.get(id) ?? []);
  return [...ordered.filter(({ task }) => blockers.has(task.id)), ...ordered.filter(({ task }) => !blockers.has(task.id))];
}

export function buildStepPlan<T extends Placed>(items: readonly T[], steps: ReadonlyMap<string, number>): StepPlan<T> {
  const open = items.filter(({ column }) => column !== 'done');
  const stepOf = ({ task }: Placed) => steps.get(task.id) ?? 1;
  const blockers = new Set(open.flatMap(({ task }) => task.waitsFor));
  const first = open.filter((item) => stepOf(item) === 1);
  const now = firstColumn(
    first.filter(({ column }) => !isStartColumn(column)),
    blockers,
  );
  const ready = firstColumn(
    first.filter(({ column }) => isStartColumn(column)),
    blockers,
  );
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
    const waiting = firstColumn(
      open.filter((item) => stepOf(item) === step),
      blockers,
    );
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

export function pathTo(id: string, links: StepPlan<unknown>['links']): ReadonlySet<string> {
  const path = new Set([id]);
  for (const task of path) links.filter(({ to }) => to === task).forEach(({ from }) => path.add(from));
  return path;
}
