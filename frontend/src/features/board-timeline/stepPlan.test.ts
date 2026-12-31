import { expect, it } from 'vitest';
import type { BoardColumn, BoardTask } from '@/domain/types';
import { ticketBook } from '@/domain/ticketBook';
import { NEVER, inWorkOrder, plannedSteps } from '@/domain/workPlan';
import { buildStepPlan, pathFrom, pathTo } from './stepPlan';

const task = (id: string, column: BoardColumn, waitsFor: string[] = []): BoardTask => ({
  id,
  key: id,
  boardId: 'board',
  parentId: null,
  title: id,
  priority: null,
  waitsFor,
  work: { kind: 'human', column },
});

it('puts a task one step after the latest task it waits for', () => {
  const tasks = [
    task('last', 'backlog', ['ready', 'middle']),
    task('middle', 'backlog', ['doing']),
    task('doing', 'doing'),
    task('ready', 'ready', ['done']),
    task('done', 'done'),
  ];
  const steps = plannedSteps(tasks, ticketBook(tasks, []));
  expect(Object.fromEntries(steps)).toEqual({ doing: 1, ready: 1, middle: 2, last: 3 });
});

it('puts a task behind one that you will not do after every step', () => {
  const dropped: BoardTask = { ...task('dropped', 'done'), work: { kind: 'human', column: 'done', wontDo: true } };
  const tasks = [dropped, task('stuck', 'backlog', ['dropped']), task('behind', 'backlog', ['stuck']), task('ready', 'ready')];
  expect(Object.fromEntries(plannedSteps(tasks, ticketBook(tasks, [])))).toEqual({ stuck: NEVER, behind: NEVER, ready: 1 });
});

const columnOf = ({ work }: BoardTask) => (work.kind === 'human' ? work.column : 'doing');

function planOf(tasks: readonly BoardTask[]) {
  const items = tasks.map((item) => ({ task: item, column: columnOf(item) }));
  const book = ticketBook(tasks, []);
  return buildStepPlan(
    inWorkOrder(items, (item) => item.task, book),
    plannedSteps(tasks, book),
  );
}

it('keeps a chain of twenty tasks in one row, one column for each step', () => {
  const chain = Array.from({ length: 20 }, (_, index) =>
    task(`t${String(index)}`, index === 0 ? 'doing' : 'backlog', index === 0 ? [] : [`t${String(index - 1)}`]),
  );
  const { columns, links } = planOf([task('alone', 'doing'), ...[...chain].reverse()]);
  expect(columns).toHaveLength(20);
  expect(columns.map(({ cells }) => cells.find(({ item }) => item.task.id !== 'alone')?.row)).toEqual(Array(20).fill(0));
  expect(links).toHaveLength(19);
  expect(links.every(({ adjacent }) => adjacent)).toBe(true);
});

it('puts work in progress above what can start, and never two tasks in one place', () => {
  const { columns, readyRow, links } = planOf([
    task('ready', 'ready'),
    task('now', 'doing'),
    task('a', 'backlog', ['now']),
    task('b', 'backlog', ['now']),
    task('last', 'backlog', ['a', 'ready']),
    task('done', 'done'),
  ]);
  const places = columns.map(({ step, cells }) => [step, ...cells.map(({ item, row }) => `${item.task.id}:${String(row)}`)]);
  expect(readyRow).toBe(1);
  expect(places).toEqual([
    [1, 'now:0', 'ready:1'],
    [2, 'a:0', 'b:1'],
    [3, 'last:0'],
  ]);
  expect(links).toContainEqual({ from: 'ready', to: 'last', adjacent: false });
});

it('puts the higher priority first, and with the same priority the task that unblocks more, also through others', () => {
  const { columns } = planOf([
    { ...task('small', 'ready'), priority: 'P1' },
    { ...task('key', 'ready'), priority: 'P1' },
    { ...task('low', 'ready'), priority: 'P3' },
    { ...task('urgent', 'ready'), priority: 'P0' },
    task('a', 'backlog', ['key']),
    task('b', 'backlog', ['a']),
    task('c', 'backlog', ['small']),
    ...['d', 'e', 'f'].map((id) => task(id, 'backlog', ['low'])),
  ]);
  expect(columns[0]?.cells.map(({ item }) => item.task.id)).toEqual(['urgent', 'key', 'small', 'low']);
});

it('follows every task that a task waits for back to the start, and nothing beside it', () => {
  const link = (from: string, to: string) => ({ from, to, adjacent: true });
  const links = [link('a', 'b'), link('b', 'd'), link('c', 'd'), link('a', 'aside'), link('d', 'after')];
  expect([...pathTo('d', links)].sort()).toEqual(['a', 'b', 'c', 'd']);
  expect([...pathTo('a', links)]).toEqual(['a']);
  expect([...pathFrom('b', links)].sort()).toEqual(['after', 'b', 'd']);
  expect([...pathFrom('after', links)]).toEqual(['after']);
});
