import { describe, expect, it } from 'vitest';
import { byPriority, isBlocking, priorityLabel, type Priority } from './priority';

const item = (id: string, priority: Priority | null) => ({ id, priority });

describe('priority order', () => {
  it('lists P0 first, P4 last of the scale, and items without a priority after it', () => {
    const sorted = byPriority([
      item('none', null),
      item('P3', 'P3'),
      item('P0', 'P0'),
      item('P4', 'P4'),
      item('P2', 'P2'),
      item('P1', 'P1'),
    ]);
    expect(sorted.map(({ id }) => id)).toEqual(['P0', 'P1', 'P2', 'P3', 'P4', 'none']);
  });

  it('names a missing priority, and lets only open P0 and P1 block', () => {
    expect(priorityLabel(null)).toBe('No priority');
    expect(priorityLabel('P2')).toBe('P2');
    expect(['P0', 'P1', 'P2', 'P3', 'P4'].map((value) => isBlocking(value as Priority))).toEqual([true, true, false, false, false]);
  });

  it('keeps the order of tasks with the same priority, and leaves the input alone', () => {
    const input = [item('a', null), item('b', 'P1'), item('c', null), item('d', 'P1')];
    expect(byPriority(input).map(({ id }) => id)).toEqual(['b', 'd', 'a', 'c']);
    expect(input.map(({ id }) => id)).toEqual(['a', 'b', 'c', 'd']);
  });
});
