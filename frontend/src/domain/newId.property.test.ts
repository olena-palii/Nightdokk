import fc from 'fast-check';
import { afterEach, expect, it, vi } from 'vitest';
import { newId } from './newId';

afterEach(() => vi.unstubAllGlobals());

it('gives different ids of one shape, also on a page without HTTPS, which has no randomUUID', () => {
  vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) });
  fc.assert(
    fc.property(fc.integer({ min: 1, max: 200 }), (count) => {
      const ids = Array.from({ length: count }, newId);
      expect(new Set(ids).size).toBe(count);
      expect(ids.every((id) => /^[0-9a-f]{32}$/.test(id))).toBe(true);
    }),
  );
});
