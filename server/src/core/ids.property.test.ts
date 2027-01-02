import fc from 'fast-check';
import { expect, it } from 'vitest';
import { Id, newId } from './ids.ts';

it('an id is the same in capital letters', () => {
  fc.assert(
    fc.property(fc.uuid({ version: [1, 4, 5, 7] }), (id) => {
      expect(Id.parse(id.toUpperCase())).toBe(id);
    }),
  );
});

it('a new id is an id that was not there before', () => {
  fc.assert(
    fc.property(fc.integer({ min: 2, max: 20 }), (count) => {
      const ids = Array.from({ length: count }, newId);
      expect(ids.map((id) => Id.parse(id))).toEqual(ids);
      expect(new Set(ids).size).toBe(count);
    }),
  );
});

it('a text that is not an id is refused', () => {
  fc.assert(
    fc.property(fc.uuid(), fc.constantFrom('{', ' ', 'x', '-'), (id, extra) => {
      expect(Id.safeParse(extra + id).success).toBe(false);
      expect(Id.safeParse(id.replaceAll('-', '')).success).toBe(false);
    }),
  );
});
