import { expect, it } from 'vitest';
import { parseRoute } from '@/domain/route';
import { INITIAL_RUNS, INITIAL_TASKS } from './mockData';
import { WAKES } from './wakeUps';

it('links every task and run of a wake message to one that exists', () => {
  const routes = Object.values(WAKES)
    .flat()
    .flatMap(({ events }) => events)
    .flatMap(({ href }) => (href ? [parseRoute(href)] : []));
  const taskIds = routes.flatMap((route) => (route.page === 'boards' && route.taskId ? [route.taskId] : []));
  const runIds = routes.flatMap((route) => (route.page === 'run' ? [route.runId] : []));
  expect(taskIds).not.toHaveLength(0);
  expect(runIds).not.toHaveLength(0);
  expect(INITIAL_TASKS.map(({ id }) => id)).toEqual(expect.arrayContaining(taskIds));
  expect(INITIAL_RUNS.map(({ id }) => id)).toEqual(expect.arrayContaining(runIds));
});
