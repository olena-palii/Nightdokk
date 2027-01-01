import fc from 'fast-check';
import { expect, it } from 'vitest';
import { sessionAddress, sessionAt, sessionDetailTab } from './sessionAddress';

it('finds the session and the tab of its own addresses', () => {
  fc.assert(
    fc.property(fc.string({ minLength: 1, unit: 'grapheme' }), fc.constantFrom('chat' as const, 'overview' as const), (id, tab) => {
      expect(sessionAt(sessionAddress(id, tab))).toEqual({ id, tab });
    }),
  );
});

it('never fails on an address that somebody typed', () => {
  fc.assert(
    fc.property(fc.string(), (typed) => {
      const found = sessionAt(`#/session/${typed}`);
      expect(['chat', 'overview', undefined]).toContain(found?.tab);
      expect(['chat', 'overview']).toContain(sessionDetailTab(typed));
    }),
  );
});
