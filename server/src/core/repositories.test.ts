import { expectTypeOf, it } from 'vitest';
import type { SynchronousWork } from './repositories.ts';

it('a transaction takes work without a promise only', () => {
  expectTypeOf<SynchronousWork<number>>().toEqualTypeOf<() => number>();
  expectTypeOf<SynchronousWork<Promise<number>>>().toEqualTypeOf<() => never>();
});
