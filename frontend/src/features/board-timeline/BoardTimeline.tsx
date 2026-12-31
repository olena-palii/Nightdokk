import { Fragment, useMemo, useState, type CSSProperties } from 'react';
import type { BoardTask } from '@/domain/types';
import { NEVER, inWorkOrder, plannedSteps } from '@/domain/workPlan';
import { DependencyArrows, type Dependency } from '@/features/dependency-arrows/DependencyArrows';
import { ItemKey } from '@/features/item-keys/ItemKey';
import { TypeIcon } from '@/features/task-type/TypeIcon';
import { useTicketBook } from '@/features/ticket-book/useTicketBook';
import { useBoardsStore } from '@/store/boards';
import { Button, EmptyState, Panel, cx, focusRing } from '@/ui';
import { PlanCard, type PlanCardProps } from './PlanCard';
import { buildStepPlan, pathTo, type PlanColumn, type PlanItem, type StepPlan } from './stepPlan';

const ofThisBoard = (cells: PlanColumn<PlanItem>['cells']) => cells.filter(({ item }) => !item.otherBoard).length;

const PLACE = '@min-[40rem]:[grid-area:var(--place)]';

function place(row: number, column: number): CSSProperties {
  return { '--place': `${String(row)} / ${String(column)}` } as CSSProperties;
}

function StepHeading({ label, count, row, column }: { label: string; count: number; row: number; column: number }) {
  return (
    <h3 style={place(row, column)} className={cx('flex items-baseline gap-2 pt-2 text-style-subheading', PLACE)}>
      {label}
      {count > 0 ? <span className="text-style-caption tabular-nums">{count}</span> : null}
    </h3>
  );
}

function DoneTasks({ items }: { items: readonly PlanItem[] }) {
  return (
    <ul
      aria-label="Done tasks"
      className="grid gap-x-6 border-b border-divider px-4 py-2 @min-[40rem]:grid-cols-2 @min-[70rem]:grid-cols-3">
      {items.map(({ task, onOpenDetails }) => (
        <li key={task.id} className="flex min-h-9 min-w-0 items-center gap-1.5">
          <TypeIcon type={task.type} />
          <ItemKey value={task.key} />
          <button
            type="button"
            title={task.title}
            onClick={onOpenDetails}
            className={cx('min-w-0 cursor-pointer truncate text-left text-style-body hover:underline', focusRing)}>
            {task.title}
          </button>
        </li>
      ))}
    </ul>
  );
}

interface PathPick {
  picked: string | null;
  path: ReadonlySet<string> | null;
  waiting: ReadonlySet<string>;
  choose: (taskId: string, toggles: boolean) => void;
  hover: (taskId: string | null) => void;
}

function lookOf(taskId: string, { picked, path }: PathPick): PlanCardProps['look'] {
  if (taskId === picked) return 'picked';
  if (path === null) return 'plain';
  return path.has(taskId) ? 'on-path' : 'aside';
}

interface StepProps {
  column: PlanColumn<PlanItem>;
  index: number;
  readyRow: number;
  pick: PathPick;
}

function StepCells({
  cells,
  index,
  rowOf,
  pick,
}: { cells: PlanColumn<PlanItem>['cells']; rowOf: (row: number) => number } & Pick<StepProps, 'index' | 'pick'>) {
  return (
    <ul className="contents">
      {cells.map(({ item, row }) => (
        <PlanCard
          key={item.task.id}
          item={item}
          style={place(rowOf(row), index + 1)}
          hasPath={pick.waiting.has(item.task.id)}
          look={lookOf(item.task.id, pick)}
          onPick={(toggles) => pick.choose(item.task.id, toggles)}
          onHover={(over) => pick.hover(over ? item.task.id : null)}
        />
      ))}
    </ul>
  );
}

function Step({ column: { step, cells }, index, readyRow, pick }: StepProps) {
  const headings = readyRow > 0 ? 1 : 0;
  const rowOf = (row: number) => row + 2 + (row >= readyRow ? headings : 0);
  if (step > 1) {
    const label = step === NEVER ? 'Needs a decision' : `Step ${String(step)}`;
    return (
      <section aria-label={label} className="contents">
        <StepHeading label={label} count={ofThisBoard(cells)} row={1} column={index + 1} />
        <StepCells {...{ cells, index, rowOf, pick }} />
      </section>
    );
  }
  const groups = [
    { label: 'Now', row: 1, cells: cells.filter(({ row }) => row < readyRow) },
    { label: 'Can start', row: readyRow + 1 + headings, cells: cells.filter(({ row }) => row >= readyRow) },
  ];
  return groups
    .filter((group) => group.cells.length > 0)
    .map((group) => (
      <section key={group.label} aria-label={group.label} className="contents">
        <StepHeading label={group.label} count={ofThisBoard(group.cells)} row={group.row} column={index + 1} />
        <StepCells {...{ cells: group.cells, index, rowOf, pick }} />
      </section>
    ));
}

function Steps({ plan }: { plan: StepPlan<PlanItem> }) {
  const [chosen, setChosen] = useState<string | null>(null);
  const [hovered, hover] = useState<string | null>(null);
  const links = JSON.stringify(plan.links);
  const dependencies = useMemo(() => JSON.parse(links) as Dependency[], [links]);
  const waiting = new Set(plan.links.map(({ to }) => to));
  const picked = chosen !== null && waiting.has(chosen) ? chosen : null;
  const focused = picked ?? hovered;
  const path = focused !== null && waiting.has(focused) ? pathTo(focused, plan.links) : null;
  const choose = (taskId: string, toggles: boolean) => setChosen(waiting.has(taskId) && !(toggles && taskId === picked) ? taskId : null);
  const pick: PathPick = { picked, path, waiting, choose, hover };
  return (
    <div data-steps-scroll className="overflow-x-auto p-4 pt-2">
      <div
        className="relative grid grid-cols-1 gap-y-3 @min-[40rem]:w-max @min-[40rem]:grid-cols-(--steps) @min-[40rem]:gap-x-12"
        style={{ '--steps': `repeat(${String(plan.columns.length)}, 15rem)` } as CSSProperties}>
        {plan.columns.map((column, index) => (
          <Fragment key={column.step}>
            <Step column={column} index={index} readyRow={plan.readyRow} pick={pick} />
          </Fragment>
        ))}
        <DependencyArrows dependencies={dependencies} path={path} />
      </div>
    </div>
  );
}

interface BoardTimelineProps {
  items: readonly PlanItem[];
  itemOf: (task: BoardTask) => PlanItem;
}

export function BoardTimeline({ items, itemOf }: BoardTimelineProps) {
  const { boards, tickets } = useBoardsStore();
  const book = useTicketBook();
  const [showDone, setShowDone] = useState(false);
  const waiting = items.filter(({ column }) => column !== 'done').map(({ task }) => task);
  const fromOtherBoards = new Set(waiting.flatMap((task) => book.workBefore(task).filter(({ boardId }) => boardId !== task.boardId)));
  const nameOf = ({ boardId }: BoardTask) => boards.find(({ id }) => id === boardId)?.name;
  const shown = [...items, ...[...fromOtherBoards].map((task) => ({ ...itemOf(task), otherBoard: nameOf(task) }))];
  const withWorkBefore = (task: BoardTask): BoardTask => ({ ...task, waitsFor: book.workBefore(task).map(({ id }) => id) });
  const plan = buildStepPlan(
    inWorkOrder(shown, ({ task }) => task, book).map((item) => ({ ...item, task: withWorkBefore(item.task) })),
    plannedSteps(tickets, book),
  );
  const done = items.filter(({ column }) => column === 'done');

  return (
    <Panel as="section" aria-label="Timeline" className="overflow-x-clip">
      <div className="flex min-h-11 flex-wrap items-center justify-between gap-2 border-b border-divider px-4 py-1">
        <p className="text-style-caption">
          A task can start when every task it waits for is done. Point at a card to see the path to it, click to keep it.
        </p>
        {done.length > 0 ? (
          <Button size="sm" variant="ghost" aria-expanded={showDone} onClick={() => setShowDone(!showDone)}>
            {showDone ? 'Hide' : 'Show'} {done.length} done
          </Button>
        ) : null}
      </div>
      {showDone ? <DoneTasks items={done} /> : null}
      {plan.columns.length === 0 ? <EmptyState>Everything here is done.</EmptyState> : <Steps plan={plan} />}
    </Panel>
  );
}
