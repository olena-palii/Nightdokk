import { expect, it } from 'vitest';
import { used } from './partly.ts';

it('reads one of two', () => {
  expect(used).toBe(1);
});
