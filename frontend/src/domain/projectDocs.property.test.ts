import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { docsOn, docTitle, linkedDoc, openedDoc, type ProjectDocs } from './projectDocs';

const path = fc.constantFrom('README.md', 'SPEC.md', 'docs/a.md', 'docs/b.md', 'docs/deep/c.md');
const text = fc.string({ maxLength: 8 });
const project: fc.Arbitrary<ProjectDocs> = fc
  .record({ main: fc.dictionary(path, text), changes: fc.dictionary(path, fc.option(text)) })
  .map(({ main, changes }) => ({ projectId: 'p', main, branches: [{ name: 'feat/a', runId: 'run-1', changes }] }));

function expectedState(old: string | undefined, next: string | null | undefined) {
  if (next === null) return 'deleted';
  if (old === undefined) return 'new';
  return old === next ? 'same' : 'changed';
}

describe('the documents of a project', () => {
  it('shows main as it is, with nothing marked as changed', () => {
    fc.assert(
      fc.property(project, (docs) => {
        const shown = docsOn(docs, null);
        expect(Object.fromEntries(shown.map((doc) => [doc.path, doc.text]))).toEqual({ ...docs.main });
        expect(shown.every(({ state }) => state === 'same')).toBe(true);
      }),
    );
  });

  it('gives a branch every document once, and marks exactly the ones that differ from main', () => {
    fc.assert(
      fc.property(project, (docs) => {
        const all = { ...docs.main, ...docs.branches[0]?.changes };
        const shown = docsOn(docs, 'feat/a');
        const expected = Object.entries(all).flatMap(([file, next]) => (file in docs.main || next !== null ? [file] : []));
        expect(shown.map((doc) => doc.path).sort()).toEqual(expected.sort());
        for (const doc of shown) {
          const old = docs.main[doc.path];
          const next = all[doc.path];
          expect(doc.state).toBe(expectedState(old, next));
          expect(doc.before).toBe(old ?? '');
          expect(doc.text).toBe(next ?? '');
        }
      }),
    );
  });

  it('opens the asked document or none, and the README when nothing is asked', () => {
    fc.assert(
      fc.property(project, path, (docs, asked) => {
        const shown = docsOn(docs, 'feat/a');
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
    const shown = docsOn({ main: { 'SPEC.md': '', 'docs/a.md': '', 'docs/deep/c.md': '' }, branches: [] }, null);
    expect(linkedDoc(shown, 'docs/a.md', '../SPEC.md#limits')?.path).toBe('SPEC.md');
    expect(linkedDoc(shown, 'docs/a.md', './deep/c.md')?.path).toBe('docs/deep/c.md');
    expect(linkedDoc(shown, 'docs/a.md', 'missing.md')).toBeNull();
    for (const href of ['https://example.com/SPEC.md', '#SPEC.md', '/SPEC.md', 'mailto:SPEC.md'])
      expect(linkedDoc(shown, 'README.md', href)).toBeNull();
  });
});
