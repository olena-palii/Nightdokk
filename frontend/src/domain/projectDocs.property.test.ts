import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { docsOf, docTitle, linkedDoc, openedDoc } from './projectDocs';

const path = fc.constantFrom('README.md', 'SPEC.md', 'docs/a.md', 'docs/b.md', 'docs/deep/c.md');
const text = fc.string({ maxLength: 8 });
const main = fc.dictionary(path, text);

describe('the documents of a project', () => {
  it('shows every file once, with its text', () => {
    fc.assert(
      fc.property(main, (files) => {
        const shown = docsOf({ main: files });
        expect(shown).toHaveLength(Object.keys(files).length);
        expect(Object.fromEntries(shown.map((doc) => [doc.path, doc.text]))).toEqual({ ...files });
      }),
    );
  });

  it('opens the asked document or none, and the README when nothing is asked', () => {
    fc.assert(
      fc.property(main, path, (files, asked) => {
        const shown = docsOf({ main: files });
        expect(openedDoc(shown, asked)?.path ?? null).toBe(shown.some((doc) => doc.path === asked) ? asked : null);
        const first = openedDoc(shown, null);
        if (shown.some((doc) => doc.path === 'README.md')) expect(first?.path).toBe('README.md');
        else expect(first).toBe(shown[0] ?? null);
      }),
    );
  });

  it('names a document by its first heading, or by its file', () => {
    expect(docTitle('docs/a.md', 'intro\n# How it works\n# Other')).toBe('How it works');
    expect(docTitle('docs/a.md', 'no heading')).toBe('a.md');
  });

  it('follows a link relative to the document it is in, and leaves other addresses alone', () => {
    const shown = docsOf({ main: { 'SPEC.md': '', 'docs/a.md': '', 'docs/deep/c.md': '' } });
    expect(linkedDoc(shown, 'docs/a.md', '../SPEC.md#limits')?.path).toBe('SPEC.md');
    expect(linkedDoc(shown, 'docs/a.md', './deep/c.md')?.path).toBe('docs/deep/c.md');
    expect(linkedDoc(shown, 'docs/a.md', 'missing.md')).toBeNull();
    for (const href of ['https://example.com/SPEC.md', '#SPEC.md', '/SPEC.md', 'mailto:SPEC.md'])
      expect(linkedDoc(shown, 'README.md', href)).toBeNull();
  });
});
