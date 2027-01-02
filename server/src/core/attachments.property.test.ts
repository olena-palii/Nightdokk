import { posix } from 'node:path';
import fc from 'fast-check';
import { expect, it } from 'vitest';
import { checkAttachmentName } from './attachments.ts';

const parts = fc.string({ unit: fc.constantFrom('a', 'b', '.', ' ', '~', '-'), maxLength: 6 });
const REFUSAL = 'Upload name must be a filename';

it('an accepted name stays in its folder', () => {
  fc.assert(
    fc.property(fc.oneof(parts, fc.constantFrom('', '.', '..')), (name) => {
      if (['', '.', '..'].includes(name)) expect(() => checkAttachmentName(name)).toThrow(REFUSAL);
      else {
        checkAttachmentName(name);
        const placed = posix.join('/folder', name);
        expect([posix.dirname(placed), posix.basename(placed)]).toEqual(['/folder', name]);
      }
    }),
  );
});

it('a name with a folder is refused', () => {
  fc.assert(
    fc.property(parts, parts, (before, after) => {
      expect(() => checkAttachmentName(`${before}/${after}`)).toThrow(REFUSAL);
    }),
  );
});
