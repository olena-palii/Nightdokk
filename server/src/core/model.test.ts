import { expect, it } from 'vitest';
import { z } from 'zod';
import { InvalidValueError } from './errors.ts';
import { change, create, model, readJson } from './model.ts';

const Point = model({ x: z.int(), y: z.int().default(5) });

it('a change without a value does not bring back the default', () => {
  const point = create(Point, { x: 1, y: 2 });
  expect(() => change(Point, point, { y: undefined })).toThrow('A change of y needs a value');
});

it('an error of the data says which field is wrong', () => {
  expect(() => readJson(Point, '{"x": "1"}')).toThrow(/expected int|expected number/);
  expect(() => readJson(Point, '{"x": "1"}')).toThrow('at x');
  expect(() => readJson(Point, '{"x": NaN}')).toThrow('Not JSON');
  expect(() => readJson(Point, '{')).toThrow(InvalidValueError);
});
