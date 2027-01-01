import { expect, it } from 'vitest';
import { z } from 'zod';
import { textOf } from './text.ts';

it('the API description names the limits of a text', () => {
  expect(z.toJSONSchema(textOf(1, 100))).toMatchObject({ type: 'string', minLength: 1, maxLength: 100 });
});
