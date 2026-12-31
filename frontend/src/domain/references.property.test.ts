import fc from 'fast-check';
import { expect, it } from 'vitest';
import { splitReferences } from './references';

const reference = fc.constantFrom('run-105', 'proof-1', 'design-12', 'GC-6', 'run-routing');

it('never loses or adds a character', () => {
  fc.assert(
    fc.property(fc.array(fc.oneof(fc.string(), reference, fc.constantFrom(' ', '.'))), (pieces) => {
      const text = pieces.join('');
      const parts = splitReferences(text).map((part) => part.text);
      expect(parts.join('')).toBe(text);
    }),
  );
});

it('finds every run, proof, note, ticket and skill between other words, in their order', () => {
  fc.assert(
    fc.property(fc.array(reference), (references) => {
      const text = references.map((item) => `See ${item}, `).join('');
      const found = splitReferences(text).filter((part) => part.reference);
      expect(found.map((part) => part.text)).toEqual(references);
    }),
  );
});
