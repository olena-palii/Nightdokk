import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { blockedTaskCount, dependencyRefusal, dependents, openDependencies } from './dependencies';
import type { BoardTask } from './types';
import { INITIAL_TASKS } from '@/mocks/mockData';

const [seed] = INITIAL_TASKS;
if (!seed) throw new Error('No seed task');

const graph = fc
  .array(fc.record({ waits: fc.array(fc.nat(20), { maxLength: 3 }), project: fc.constantFrom('one', 'two'), done: fc.boolean() }), {
    minLength: 1,
    maxLength: 10,
  })
  .map((nodes) => {
    const tasks: BoardTask[] = nodes.map((node, index) => ({
      ...seed,
      id: `task-${String(index)}`,
      key: `ND-${String(index)}`,
      waitsFor: index === 0 ? [] : [...new Set(node.waits.map((wait) => `task-${String(wait % index)}`))],
    }));
    const projects = new Map(nodes.map((node, index) => [`task-${String(index)}`, node.project]));
    const done = new Set(nodes.flatMap((node, index) => (node.done ? [`task-${String(index)}`] : [])));
    return {
      tasks,
      projectOf: (task: BoardTask) => projects.get(task.id) ?? 'one',
      isDone: (task: BoardTask) => done.has(task.id),
    };
  });
const pick = fc.nat(100);
const at = (tasks: readonly BoardTask[], index: number): BoardTask => tasks[index % tasks.length] ?? seed;

function hasCircle(tasks: readonly BoardTask[]): boolean {
  let left = [...tasks];
  for (;;) {
    const ids = new Set(left.map((task) => task.id));
    const next = left.filter((task) => task.waitsFor.some((id) => ids.has(id)));
    if (next.length === left.length) return left.length > 0;
    left = next;
  }
}

describe('task dependencies', () => {
  it('allows only new links that stay within one project and never close a circle', () => {
    fc.assert(
      fc.property(graph, pick, pick, ({ tasks, projectOf }, from, to) => {
        const task = at(tasks, from);
        const dependency = at(tasks, to);
        const linked = tasks.map((item) => (item.id === task.id ? { ...item, waitsFor: [...item.waitsFor, dependency.id] } : item));
        const allowed = dependencyRefusal(tasks, projectOf, task.id, dependency.id) === null;
        expect(allowed).toBe(projectOf(task) === projectOf(dependency) && !task.waitsFor.includes(dependency.id) && !hasCircle(linked));
      }),
    );
  });

  it('lists as open only unfinished tasks that list the task back as a dependent', () => {
    fc.assert(
      fc.property(graph, pick, ({ tasks, isDone }, index) => {
        const task = at(tasks, index);
        const byId = new Map(tasks.map((item) => [item.id, item]));
        const open = openDependencies(task, byId, isDone);
        for (const dependency of open) {
          expect(isDone(dependency)).toBe(false);
          expect(task.waitsFor).toContain(dependency.id);
          expect(dependents(dependency, tasks)).toContain(task);
        }
        expect(openDependencies(task, byId, () => true)).toEqual([]);
        expect(openDependencies(task, byId, () => false).map((item) => item.id)).toEqual(task.waitsFor);
      }),
    );
  });

  it('counts at least the unfinished direct dependents and never more than the other unfinished tasks', () => {
    fc.assert(
      fc.property(graph, pick, ({ tasks, isDone }, index) => {
        const task = at(tasks, index);
        const blocked = blockedTaskCount(task.id, tasks, isDone);
        expect(blocked).toBeGreaterThanOrEqual(dependents(task, tasks).filter((item) => !isDone(item)).length);
        expect(blocked).toBeLessThanOrEqual(tasks.filter((item) => item.id !== task.id && !isDone(item)).length);
        expect(blocked).toBeLessThanOrEqual(blockedTaskCount(task.id, tasks, () => false));
        expect(blockedTaskCount(task.id, tasks, () => true)).toBe(0);
      }),
    );
  });
});
