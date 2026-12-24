import { describe, expect, it } from 'vitest';
import { MAX_FILES, addAttachments } from './attachments';

const file = (name: string, mb: number) => new File([new Uint8Array(mb * 1024 * 1024)], name);

describe('addAttachments', () =>
  it('leaves out files over the size limit and past the count, and says why', () => {
    const result = addAttachments([], [file('small.png', 1), file('huge.mov', 25)]);
    expect(result.files.map(({ name }) => name)).toEqual(['small.png']);
    expect(result.problem).toBe('huge.mov is larger than 20 MB.');
    const full = Array.from({ length: MAX_FILES }, (_, i) => file(`f${String(i)}`, 0));
    expect(addAttachments(full, [file('one-more', 0)])).toEqual({ files: full, problem: 'A message takes at most 10 files.' });
  }));
