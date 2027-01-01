import fc from 'fast-check';
import { expect, it } from 'vitest';
import { z } from 'zod';
import { change, create, InvalidDataError, model, read, readJson } from './model.ts';

const Point = model({ x: z.int(), y: z.int().default(0), name: z.string().nullable().default(null) });
const points = fc.record({ x: fc.integer(), y: fc.integer(), name: fc.option(fc.string()) });

it('a saved value reads back unchanged and frozen', () => {
  fc.assert(
    fc.property(points, (fields) => {
      const found = readJson(Point, JSON.stringify(create(Point, fields)));
      expect(found).toEqual(fields);
      expect(Object.isFrozen(found)).toBe(true);
    }),
  );
});

it('a change touches only what it names', () => {
  fc.assert(
    fc.property(points, fc.integer(), (fields, x) => {
      const before = create(Point, fields);
      expect(change(Point, before, { x })).toEqual({ ...fields, x });
      expect(before).toEqual(fields);
    }),
  );
});

it('a text that is not JSON or has another shape is one kind of error', () => {
  fc.assert(
    fc.property(fc.oneof(fc.string(), fc.json()), (text) => {
      expect(() => readJson(Point, text)).toThrow(InvalidDataError);
    }),
  );
});

it('only a whole number that JavaScript holds exactly is a count', () => {
  fc.assert(
    fc.property(fc.bigInt({ min: 0n, max: 2n ** 60n }), (number) => {
      const isExact = number <= BigInt(Number.MAX_SAFE_INTEGER);
      expect(z.int().safeParse(JSON.parse(String(number))).success).toBe(isExact);
    }),
  );
});

it('an unknown field is refused', () => {
  fc.assert(
    fc.property(
      fc.string().filter((name) => !['x', 'y', 'name'].includes(name)),
      (name) => {
        expect(() =>
          read(
            Point,
            Object.fromEntries([
              ['x', 1],
              [name, 1],
            ]),
          ),
        ).toThrow(InvalidDataError);
      },
    ),
  );
});
