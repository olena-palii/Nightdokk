import fc from 'fast-check';
import { expect, it } from 'vitest';
import {
  approveText,
  changesSinceApproval,
  changesToApprove,
  criteriaOf,
  currentVersion,
  designSections,
  lastApproval,
  sectionBody,
  sectionsOf,
  textOf,
  type DesignText,
} from './designText';

const AT = '2026-12-13 23:59';
const lines = fc
  .array(fc.constantFrom('one', '- two', '### three', 'note-12'), { minLength: 1, maxLength: 4 })
  .map((all) => all.join('\n'));
const chosen = fc.subarray([...designSections]);

it('reads back every section of a text, with the words before the first one', () => {
  fc.assert(
    fc.property(
      fc.constantFrom('', 'An idea in one line.'),
      chosen,
      fc.array(lines, { minLength: 6, maxLength: 6 }),
      (intro, titles, bodies) => {
        const parts = titles.map((title, index) => ({ title, body: bodies[index] ?? '' }));
        const text = [intro, ...parts.map(({ title, body }) => `## ${title}\n\n${body}`)].join('\n\n');
        expect(sectionsOf(text)).toEqual([...(intro === '' ? [] : [{ title: null, body: intro }]), ...parts]);
        for (const { title, body } of parts) expect(sectionBody(text, title)).toBe(body);
      },
    ),
  );
});

it('takes only the lines of a list as criteria', () => {
  fc.assert(
    fc.property(fc.array(fc.constantFrom('- one', 'A note', '- two'), { maxLength: 5 }), (all) => {
      const criteria = criteriaOf(`## Goal\n\n- not this\n\n## Acceptance criteria\n\n${all.join('\n')}`);
      expect(criteria).toEqual(all.filter((line) => line.startsWith('- ')).map((line) => line.slice(2)));
    }),
  );
});

const version = fc.record({ text: fc.constantFrom('one', 'two', 'three'), small: fc.boolean() });
const design: fc.Arbitrary<DesignText> = fc
  .tuple(fc.array(version, { minLength: 1, maxLength: 6 }), fc.nat({ max: 6 }))
  .map(([versions, approved]) => ({
    versions: versions.map(({ text, small }) => ({ text, author: 'Manager', reason: '', at: AT, ...(small ? { small: true } : {}) })),
    approvals: approved > 0 && approved <= versions.length ? [{ version: approved, at: AT }] : [],
  }));

it('has changes exactly when the text differs from the approved one', () => {
  fc.assert(
    fc.property(design, (item) => {
      const approval = lastApproval(item);
      const differs = approval !== null && textOf(item, approval.version) !== textOf(item);
      expect(changesSinceApproval(item).length > 0).toBe(differs);
      expect(changesToApprove(item)).toEqual(changesSinceApproval(item).filter(({ small }) => !small));
    }),
  );
});

it('moves an approval only forward, to a version that exists', () => {
  fc.assert(
    fc.property(design, fc.integer({ min: -1, max: 8 }), (item, wanted) => {
      const before = lastApproval(item)?.version ?? 0;
      const after = approveText(item, wanted, AT);
      const possible = wanted > before && wanted <= currentVersion(item);
      expect(lastApproval(after)?.version ?? 0).toBe(possible ? wanted : before);
      expect(after.versions).toEqual(item.versions);
      if (possible && wanted === currentVersion(item)) expect(changesSinceApproval(after)).toEqual([]);
    }),
  );
});
