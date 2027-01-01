import fc from 'fast-check';
import { expect, it } from 'vitest';
import { Lock, Locks } from './lock.ts';

const steps = fc.array(fc.integer({ min: 0, max: 3 }), { minLength: 1, maxLength: 12 });

async function pause(times: number): Promise<void> {
  for (let time = 0; time < times; time += 1) await Promise.resolve();
}

it('one holder at a time, in the order of asking, whatever fails or leaves', async () => {
  const jobs = fc.array(fc.record({ length: fc.integer({ min: 0, max: 4 }), ends: fc.constantFrom('well', 'badly', 'left') }), {
    minLength: 1,
    maxLength: 10,
  });
  await fc.assert(
    fc.asyncProperty(jobs, async (wanted) => {
      const lock = new Lock('other');
      const entered: number[] = [];
      let inside = 0;
      const results = wanted.map(({ length, ends }, index) => {
        const leaving = new AbortController();
        const result = lock.hold(
          async () => {
            inside += 1;
            expect(inside).toBe(1);
            entered.push(index);
            await pause(length);
            inside -= 1;
            if (ends === 'badly') throw new Error('badly');
          },
          { signal: leaving.signal },
        );
        if (ends === 'left') leaving.abort(new Error('left'));
        return result;
      });
      const settled = await Promise.allSettled(results);
      const hasEntered = (index: number): boolean => index === 0 || wanted[index]?.ends !== 'left';
      expect(entered).toEqual(wanted.map((_, index) => index).filter(hasEntered));
      expect(settled.map(({ status }) => status === 'fulfilled')).toEqual(
        wanted.map(({ ends }, index) => hasEntered(index) && ends !== 'badly'),
      );
      expect(lock.isHeld).toBe(false);
    }),
  );
});

it('two keys never wait for each other, and the same key always does', async () => {
  await fc.assert(
    fc.asyncProperty(steps, async (keys) => {
      const locks = new Locks('session');
      const gate = Promise.withResolvers<undefined>();
      const entered: number[] = [];
      const all = keys.map((key) =>
        locks.hold(String(key), async () => {
          entered.push(key);
          await gate.promise;
        }),
      );
      expect(entered).toEqual([...new Set(keys)]);
      gate.resolve(undefined);
      await Promise.all(all);
      expect(entered.toSorted()).toEqual(keys.toSorted());
      expect(keys.some((key) => locks.isHeld(String(key)))).toBe(false);
    }),
  );
});
