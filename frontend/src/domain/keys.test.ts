import { describe, expect, it } from 'vitest';
import { findByKey, keySequences, matchesSearch, parseKey, takeKey } from './keys';

describe('key sequence', () => {
  it('continues after the highest number of each prefix, gaps included', () => {
    const sequences = keySequences(['GC-1', 'GC-7', 'ND-3', 'GC-4']);
    expect(sequences).toEqual({ GC: 8, ND: 4 });
  });

  it('gives out each number once and never reuses one', () => {
    let sequences = keySequences(['GC-1', 'GC-2']);
    const taken: string[] = [];
    for (let index = 0; index < 3; index += 1) {
      const [key, next] = takeKey(sequences, 'GC');
      taken.push(key);
      sequences = next;
    }
    expect(taken).toEqual(['GC-3', 'GC-4', 'GC-5']);
    expect(takeKey(keySequences(['GC-1']), 'GC')[0]).toBe('GC-2');
    expect(takeKey(sequences, 'GC')[0]).toBe('GC-6');
  });

  it('starts a new project at 1, apart from the other projects', () => {
    const [key, sequences] = takeKey({ GC: 12 }, 'OA');
    expect(key).toBe('OA-1');
    expect(sequences).toEqual({ GC: 12, OA: 2 });
  });

  it('refuses repeated and malformed keys', () => {
    expect(() => keySequences(['GC-1', 'GC-1'])).toThrow('used twice');
    expect(() => keySequences(['GC-01'])).toThrow('Malformed');
    expect(() => keySequences(['gc-1'])).toThrow('Malformed');
  });
});

describe('search by key', () => {
  it('reads a key in any case', () => {
    expect(parseKey('gc-12')).toEqual({ prefix: 'GC', number: 12 });
    expect(parseKey(' GC-12 ')).toEqual({ prefix: 'GC', number: 12 });
    expect(parseKey('GC 12')).toBeNull();
  });

  it('finds exactly the item with a whole key, in any case', () => {
    expect(matchesSearch('GC-12', 'GC-12', ['Fix rounding'])).toBe(true);
    expect(matchesSearch('gc-12', 'GC-12', ['Fix rounding'])).toBe(true);
    expect(matchesSearch('GC-1', 'GC-12', ['Fix rounding'])).toBe(false);
    expect(matchesSearch('ND-12', 'GC-12', ['Fix rounding'])).toBe(false);
  });

  it('looks for anything else in the key and the texts', () => {
    expect(matchesSearch('gc-', 'GC-12', [])).toBe(true);
    expect(matchesSearch('round', 'GC-12', ['Fix rounding'])).toBe(true);
    expect(matchesSearch('import', 'GC-12', ['Fix rounding', 'Statement importer'])).toBe(true);
    expect(matchesSearch('csv', 'GC-12', ['Fix rounding'])).toBe(false);
    expect(matchesSearch('  ', 'GC-12', [])).toBe(true);
  });
});

describe('find by key', () => {
  const items = [{ key: 'GC-1' }, { key: 'GC-12' }];

  it('finds the item whose key was typed, in any case', () => {
    expect(findByKey(items, 'gc-12')).toBe(items[1]);
    expect(findByKey(items, 'GC-2')).toBeUndefined();
    expect(findByKey(items, 'rounding')).toBeUndefined();
  });
});
