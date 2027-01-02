import { setImmediate } from 'node:timers/promises';
import fc from 'fast-check';
import { expect, it } from 'vitest';
import { linesOf } from './lineStream.ts';

const MEBIBYTE = 1024 * 1024;
const lineSizes = fc.array(fc.oneof(fc.nat(3), fc.integer({ min: MEBIBYTE, max: 3 * MEBIBYTE })), { maxLength: 30 });

it('hands over every line once and in order, and lets only a few wait', { timeout: 60_000 }, async () => {
  await fc.assert(
    fc.asyncProperty(lineSizes, fc.array(fc.boolean(), { maxLength: 30 }), fc.boolean(), async (sizes, sleeps, fails) => {
      let waiting = 0;
      let most = 0;
      const lines = linesOf(async ({ onLine }) => {
        for (const [index, size] of sizes.entries()) {
          waiting += size;
          most = Math.max(most, waiting);
          const room = onLine(`${String(index)} ${'x'.repeat(size)}`);
          if (room instanceof Promise) await room;
          else if (sleeps[index] === true) await setImmediate();
        }
        if (fails) throw new Error('The executor is gone');
      });
      const read: string[] = [];
      const reading = (async () => {
        for await (const line of lines) {
          const [index, rest] = line.split(' ');
          waiting -= rest?.length ?? 0;
          read.push(`${String(index)} ${String(rest?.length)}`);
          if (sleeps[read.length] === true) await setImmediate();
        }
      })();
      if (fails) await expect(reading).rejects.toThrow('The executor is gone');
      else await reading;
      expect(read).toEqual(sizes.map((size, index) => `${String(index)} ${String(size)}`));
      expect(most).toBeLessThan(10 * MEBIBYTE);
    }),
  );
});
