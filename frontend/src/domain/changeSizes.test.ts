import { expect, it } from 'vitest';
import { changeSizeOf } from './changeSizes';

it.each([
  [0, 'xs'],
  [9, 'xs'],
  [10, 's'],
  [99, 's'],
  [100, 'm'],
  [299, 'm'],
  [300, 'l'],
  [699, 'l'],
  [700, 'xl'],
])('calls a change of %i lines %s, as the size labels on GitHub do', (lines, size) => {
  expect(changeSizeOf(lines)).toBe(size);
});
