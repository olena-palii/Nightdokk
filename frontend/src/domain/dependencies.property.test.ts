import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { blockedTaskCount, circleRefusal, dependencyRefusal, dependents, openDependencies, partRefusal } from './dependencies';
import { addToListOf, patchById } from './lists';
import { newTicket, putInside } from './tickets';
import type { BoardTask, Ticket } from './types';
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
      parentId: null,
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

function canAllFinish(tickets: readonly Ticket[]): boolean {
  const started = new Set<string>();
  const finished = new Set<string>();
  for (let before = -1; before < started.size + finished.size;) {
    before = started.size + finished.size;
    for (const { id, parentId, waitsFor } of tickets) {
      if ((parentId === null || started.has(parentId)) && waitsFor.every((other) => finished.has(other))) started.add(id);
      const parts = tickets.filter((part) => part.parentId === id);
      if (started.has(id) && parts.every((part) => finished.has(part.id))) finished.add(id);
    }
  }
  return finished.size === tickets.length;
}

describe('task dependencies', () => {
  it('allows only new links that stay within one project and never close a circle', () => {
    fc.assert(
      fc.property(graph, pick, pick, ({ tasks, projectOf }, from, to) => {
        const task = at(tasks, from);
        const dependency = at(tasks, to);
        const linked = tasks.map((item) => (item.id === task.id ? { ...item, waitsFor: [...item.waitsFor, dependency.id] } : item));
        const allowed = dependencyRefusal(tasks, projectOf, task.id, dependency.id) === null;
        expect(allowed).toBe(projectOf(task) === projectOf(dependency) && !task.waitsFor.includes(dependency.id) && canAllFinish(linked));
      }),
    );
  });

  it('refuses a new dependency or parent only when some ticket could then never finish', () => {
    const ids = ['a', 'b', 'c', 'd', 'e', 'f'];
    const link = fc.record({ parent: fc.boolean(), from: fc.constantFrom(...ids), to: fc.constantFrom(...ids) });
    fc.assert(
      fc.property(fc.array(link, { maxLength: 15 }), (links) => {
        let tickets: readonly Ticket[] = ids.map((id) => newTicket({ id, key: id.toUpperCase(), boardId: 'board', title: id }));
        for (const { parent, from, to } of links) {
          const linked = parent ? patchById(tickets, from, { parentId: to }) : addToListOf(tickets, from, 'waitsFor', to);
          const refusal = circleRefusal(linked, from);
          expect(refusal === null).toBe(canAllFinish(linked));
          if (refusal === null) tickets = linked;
          else expect(refusal).toContain(`${from.toUpperCase()} would wait for itself: `);
        }
      }),
    );
  });

  it('puts a ticket only inside one of its project that is not inside it, and moves its parts along', () => {
    const at = (id: string, boardId: string, parentId: string | null = null, waitsFor: string[] = []) =>
      newTicket({ id, key: id.toUpperCase(), boardId, parentId, title: id, waitsFor });
    const top = at('top', 'one');
    const middle = at('middle', 'one', 'top');
    const part = at('part', 'one', 'middle');
    const elsewhere = at('elsewhere', 'two');
    const foreign = at('foreign', 'three');
    const later = at('later', 'one', null, ['top']);
    const tickets = [top, middle, part, elsewhere, foreign, later];
    const refusal = (ticket: Ticket, parent: Ticket) =>
      partRefusal(tickets, ({ boardId }) => (boardId === 'three' ? 'other' : 'own'), ticket, parent);
    expect(refusal(top, top)).toBe('TOP cannot be part of itself.');
    expect(refusal(part, middle)).toBe('PART is already part of MIDDLE.');
    expect(refusal(top, part)).toBe('PART is already inside TOP.');
    expect(refusal(top, foreign)).toBe('FOREIGN is in another project than TOP.');
    expect(refusal(later, part)).toBe('LATER would wait for itself: LATER → TOP → MIDDLE → PART → LATER.');
    expect(refusal(top, elsewhere)).toBeNull();
    const boards = putInside(tickets, 'top', elsewhere).map(({ id, boardId }) => [id, boardId]);
    expect(Object.fromEntries(boards)).toEqual({
      top: 'two',
      middle: 'two',
      part: 'two',
      elsewhere: 'two',
      foreign: 'three',
      later: 'one',
    });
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
