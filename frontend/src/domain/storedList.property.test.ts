import fc from 'fast-check';
import { expect, it } from 'vitest';
import { parseStoredList } from './storedList';

const isStringList = (value: unknown) => Array.isArray(value) && value.every((item) => typeof item === 'string');

it('reads back every list it was given and refuses any other stored value', () => {
  fc.assert(
    fc.property(fc.array(fc.string({ unit: 'binary' })), (list) => {
      expect(parseStoredList(JSON.stringify(list), 'pinned boards')).toEqual(list);
    }),
  );
  fc.assert(
    fc.property(
      fc.jsonValue().filter((value) => !isStringList(value)),
      (value) => {
        expect(() => parseStoredList(JSON.stringify(value), 'pinned boards')).toThrow('Invalid pinned boards in session storage');
      },
    ),
  );
});
