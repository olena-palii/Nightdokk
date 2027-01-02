import { describe, expect, it } from 'vitest';
import { createRun } from '@/mocks/createRun';
import { memoryTakenText, withQueueReasons } from './queue';
import type { Run } from './types';

const run = (id: string, state: 'running' | 'queued', updatedMinAgo: number): Run =>
  createRun({
    id,
    projectId: 'nightdokk',
    title: id,
    model: 'claude-sonnet',
    effort: 'medium',
    status: { state },
    stage: 'work',
    skippedStages: [],
    now: 'Before',
    branch: id,
    updatedMinAgo,
    queuedMinAgo: updatedMinAgo,
  });

const runs = [run('new', 'queued', 2), run('a', 'running', 1), run('b', 'running', 1), run('c', 'running', 1), run('old', 'queued', 5)];
const shown = (runsAtOnce: number, freeMemoryGb: number) =>
  Object.fromEntries(withQueueReasons(runs, { runsAtOnce, freeMemoryGb }, ({ id }) => id).map(({ id, now }) => [id, now]));

describe('why a run waits', () => {
  it('names the full places on the first in the queue and that one on the others', () => {
    expect(shown(3, 1.2)).toEqual({
      old: 'Waits for a place: 3 of 3 runs work',
      new: 'Waits behind old',
      a: 'Before',
      b: 'Before',
      c: 'Before',
    });
  });

  it('keeps the place of a run that was changed meanwhile', () => {
    const touched = runs.map((run) => (run.id === 'old' ? { ...run, updatedMinAgo: 0 } : run));
    const after = withQueueReasons(touched, { runsAtOnce: 6, freeMemoryGb: 1.2 }, ({ id }) => id);
    expect(after.find(({ id }) => id === 'new')?.now).toBe('Waits behind old');
  });

  it('names the memory when a place is free', () => {
    expect(shown(6, 1.2)).toMatchObject({ old: 'Waits for memory: 1.2 GB free, 2 GB needed', new: 'Waits behind old' });
  });

  it('says how many work when more do than are allowed now', () => {
    expect(shown(2, 8)['old']).toBe('Waits for a place: 3 runs work, 2 at once');
  });

  it('leaves the queue alone when nothing holds it', () => {
    expect(shown(6, 8)).toMatchObject({ old: 'Before', new: 'Before' });
  });
});

describe('another program uses the memory', () => {
  const server = { runsAtOnce: 6, freeMemoryGb: 1.2 };
  const waiting = [run('old', 'queued', 5)];

  it('says so when no run works and one waits', () => {
    expect(memoryTakenText(waiting, server)).toBe('Nothing can start: another program uses the memory. 1.2 GB free, 2 GB needed.');
  });

  it('says nothing while a run works, without a waiting run, or with enough memory', () => {
    expect(memoryTakenText(runs, server)).toBeNull();
    expect(memoryTakenText([], server)).toBeNull();
    expect(memoryTakenText(waiting, { ...server, freeMemoryGb: 2 })).toBeNull();
  });
});
