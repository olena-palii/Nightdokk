import { describe, expect, it } from 'vitest';
import { dependencyRefusal, dependents, openDependencies } from './dependencies';
import type { BoardTask } from './types';

function task(id: string, waitsFor: string[] = [], boardId = 'gc'): BoardTask {
  return {
    id,
    key: id,
    boardId,
    parentId: null,
    title: id,
    work: { kind: 'human', column: 'backlog' },
    priority: null,
    waitsFor,
  };
}

const projectOf = (item: BoardTask) => item.boardId;

describe('refused dependencies', () => {
  const tasks = [task('GC-1'), task('GC-2', ['GC-1']), task('GC-3', ['GC-2']), task('ND-1', [], 'ad')];

  it('allows a ticket to wait for another ticket of its project only', () => {
    expect(dependencyRefusal(tasks, projectOf, 'GC-3', 'GC-1')).toBeNull();
    expect(dependencyRefusal(tasks, projectOf, 'GC-1', 'ND-1')).toBe(
      'GC-1 can only wait for tickets of its own project, and ND-1 is in another.',
    );
  });

  it('refuses a task that waits for itself', () =>
    expect(dependencyRefusal(tasks, projectOf, 'GC-2', 'GC-2')).toBe('GC-2 cannot wait for itself.'));

  it('refuses a direct circle', () =>
    expect(dependencyRefusal(tasks, projectOf, 'GC-1', 'GC-2')).toBe('GC-1 would wait for itself: GC-1 → GC-2 → GC-1.'));

  it('refuses a circle through other tasks and names the path', () =>
    expect(dependencyRefusal(tasks, projectOf, 'GC-1', 'GC-3')).toBe('GC-1 would wait for itself: GC-1 → GC-3 → GC-2 → GC-1.'));

  it('refuses a circle through a part and the ticket it is part of', () => {
    const story = task('GC-1');
    const part = { ...task('GC-2'), parentId: 'GC-1' };
    const after = task('GC-3', ['GC-1']);
    const refusal = (from: string, to: string) => dependencyRefusal([story, part, after], projectOf, from, to);
    expect(refusal('GC-2', 'GC-3')).toBe('GC-2 would wait for itself: GC-2 → GC-3 → GC-1 → GC-2.');
    expect(refusal('GC-2', 'GC-1')).toBe('GC-2 would wait for itself: GC-2 → GC-1 → GC-2.');
    expect(refusal('GC-1', 'GC-2')).toBe('GC-1 would wait for itself: GC-1 → GC-2 → GC-1.');
    expect(refusal('GC-3', 'GC-2')).toBeNull();
  });

  it('refuses a dependency that already exists', () =>
    expect(dependencyRefusal(tasks, projectOf, 'GC-2', 'GC-1')).toBe('GC-2 already waits for GC-1.'));
});

describe('what a task waits for', () => {
  const first = task('GC-1');
  const waiting = task('GC-3', ['GC-1', 'GC-2']);
  const tasks = [first, task('GC-2'), waiting];
  const byId = new Map(tasks.map((item) => [item.id, item]));

  it('lists only the dependencies that are not done', () => {
    const open = openDependencies(waiting, byId, (item) => item.id === 'GC-1');
    expect(open.map(({ key }) => key)).toEqual(['GC-2']);
  });

  it('lists what waits for a task', () => expect(dependents(first, tasks).map(({ key }) => key)).toEqual(['GC-3']));
});
