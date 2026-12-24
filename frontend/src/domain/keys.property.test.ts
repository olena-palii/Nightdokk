import fc from 'fast-check';
import { expect, it } from 'vitest';
import { findByKey, formatKey, keySequences, matchesSearch, parseKey, takeKey } from './keys';

const prefix = fc.stringMatching(/^[A-Z][A-Z0-9]{0,4}$/);
const number = fc.integer({ min: 1, max: 1_000_000 });
const key = fc.tuple(prefix, number).map(([letters, value]) => formatKey(letters, value));
const keys = fc.uniqueArray(key, { maxLength: 20 });
const padding = fc.constantFrom('', ' ', '  ', '\t');

it('reads a typed key back whatever its case and surrounding space', () => {
  fc.assert(
    fc.property(prefix, number, padding, padding, (letters, value, before, after) => {
      const typed = `${before}${formatKey(letters.toLowerCase(), value)}${after}`;
      expect(parseKey(typed)).toEqual({ prefix: letters, number: value });
    }),
  );
});

it('never hands out a key that is already used or was handed out before', () => {
  fc.assert(
    fc.property(keys, prefix, fc.integer({ min: 1, max: 5 }), (used, letters, count) => {
      let sequences = keySequences(used);
      const issued = [...used];
      for (let index = 0; index < count; index += 1) {
        const [next, rest] = takeKey(sequences, letters);
        expect(issued).not.toContain(next);
        expect(parseKey(next)?.prefix).toBe(letters);
        issued.push(next);
        sequences = rest;
      }
      expect(keySequences(issued)).toEqual(sequences);
    }),
  );
});

it('finds the one item whose key is typed, both by key and by search', () => {
  const search = fc
    .uniqueArray(key, { minLength: 1, maxLength: 10 })
    .chain((used) => fc.record({ used: fc.constant(used), wantedKey: fc.constantFrom(...used) }));
  fc.assert(
    fc.property(search, padding, ({ used, wantedKey }, space) => {
      const items = used.map((value) => ({ key: value }));
      const wanted = items.find((item) => item.key === wantedKey);
      const typed = `${space}${wantedKey.toLowerCase()}${space}`;
      expect(findByKey(items, typed)).toBe(wanted);
      expect(items.filter((item) => matchesSearch(typed, item.key, used))).toEqual([wanted]);
    }),
  );
});

it('matches any part of a text that is not itself a key', () => {
  fc.assert(
    fc.property(key, fc.string(), fc.nat(), fc.nat(), (own, text, from, length) => {
      const start = from % (text.length + 1);
      const part = text.slice(start, start + (length % (text.length + 1)));
      fc.pre(parseKey(part) === null);
      expect(matchesSearch(part, own, [text])).toBe(true);
    }),
  );
});
