import { describe, expect, it } from 'vitest';
import { addToListOf, removeFromListOf, updateById, withMember } from './lists';
import { parseStoredList } from './storedList';

const items = [
  { id: 'a', tags: ['x'] },
  { id: 'b', tags: [] as string[] },
];

describe('list helpers', () => {
  it('changes only the item with the id', () =>
    expect(updateById(items, 'b', (item) => ({ ...item, tags: ['y'] }))).toEqual([
      { id: 'a', tags: ['x'] },
      { id: 'b', tags: ['y'] },
    ]));

  it('adds a value once and takes it out again', () => {
    expect(withMember(['x'], 'y', true)).toEqual(['x', 'y']);
    expect(withMember(['x'], 'x', true)).toEqual(['x']);
    expect(withMember(['x', 'y'], 'x', false)).toEqual(['y']);
  });

  it('adds to and removes from the list field of one item', () => {
    expect(addToListOf(items, 'a', 'tags', 'y')).toEqual([
      { id: 'a', tags: ['x', 'y'] },
      { id: 'b', tags: [] },
    ]);
    expect(addToListOf(items, 'a', 'tags', 'x')).toEqual(items);
    expect(removeFromListOf(items, 'a', 'tags', 'x')).toEqual([
      { id: 'a', tags: [] },
      { id: 'b', tags: [] },
    ]);
  });
});

describe('parseStoredList', () => {
  it('reads a stored list of strings, and nothing as an empty list', () => {
    expect(parseStoredList('["a","b"]', 'boards')).toEqual(['a', 'b']);
    expect(parseStoredList(null, 'boards')).toEqual([]);
  });

  it('throws on anything else, naming what was stored', () =>
    expect(() => parseStoredList('[1]', 'pinned boards')).toThrow('Invalid pinned boards in session storage'));
});
