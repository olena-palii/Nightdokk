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
  picturesOf,
  saveVersion,
  sectionBody,
  sectionsOf,
  textOf,
  writeSection,
  type DesignText,
} from './designText';

const AT = '2026-12-13 23:59';
const body = fc
  .array(fc.constantFrom('one', '- two', '', '### three', '## four', 'design-12'), { maxLength: 4 })
  .map((lines) => lines.join('\n').trim());
const write = fc.record({ section: fc.constantFrom(...designSections), body });
const intro = fc.constantFrom('', 'An idea in one line.', 'Two lines\n\nof an idea.');
const document = fc
  .tuple(intro, fc.array(write, { maxLength: 6 }))
  .map(([start, writes]) => writes.reduce<string>((text, next) => writeSection(text, next.section, next.body), start));

it('writes one section and leaves every other one as it is', () => {
  fc.assert(
    fc.property(document, write, (text, next) => {
      fc.pre(sectionsOf(text).every(({ title }) => title !== null));
      const after = writeSection(text, next.section, next.body);
      expect(sectionBody(after, next.section)).toBe(next.body.replace(/^## /gm, '### '));
      for (const other of designSections.filter((section) => section !== next.section)) {
        expect(sectionBody(after, other)).toBe(sectionBody(text, other));
      }
    }),
  );
});

it('keeps the words of an idea as the start of its design', () => {
  fc.assert(
    fc.property(intro, fc.array(write, { minLength: 1, maxLength: 5 }), (start, writes) => {
      const others = writes.filter(({ section }) => section !== 'Design');
      fc.pre(others.length > 0);
      const text = others.reduce<string>((all, next) => writeSection(all, next.section, next.body), start);
      expect(sectionBody(text, 'Design')).toBe(start);
    }),
  );
});

it('always has the sections in the same order, each once', () => {
  fc.assert(
    fc.property(document, (text) => {
      const titles = sectionsOf(text).flatMap(({ title }) => (title === null ? [] : [title]));
      expect(titles).toEqual(designSections.filter((section) => titles.includes(section)));
    }),
  );
});

const step = fc.oneof(
  fc.record({
    do: fc.constant('save' as const),
    text: fc.constantFrom('one', 'two', 'three'),
    small: fc.boolean(),
    picture: fc.constantFrom(undefined, 'first', 'second'),
  }),
  fc.constant({ do: 'approve' as const }),
);
type Step = typeof step extends fc.Arbitrary<infer T> ? T : never;
const START: DesignText = { versions: [{ text: 'one', author: 'You', reason: '', at: AT }], approvals: [] };
const take = (design: DesignText, next: Step): DesignText =>
  next.do === 'approve'
    ? approveText(design, currentVersion(design), AT)
    : saveVersion(design, {
        text: next.text,
        author: 'Manager',
        reason: '',
        at: AT,
        ...(next.small ? { small: true } : {}),
        ...(next.picture ? { pictures: { shot: { title: next.picture, columns: [], before: [], after: [] } } } : {}),
      });
const history = fc.array(step, { maxLength: 12 }).map((steps) => steps.reduce(take, START));

it('never changes the text of an earlier version', () => {
  fc.assert(
    fc.property(history, step, (before, next) => {
      const after = take(before, next);
      for (let version = 1; version <= currentVersion(before); version += 1) expect(textOf(after, version)).toBe(textOf(before, version));
    }),
  );
});

it('has changes exactly when the text or a picture differs from the approved one', () => {
  fc.assert(
    fc.property(history, (design) => {
      const approval = lastApproval(design);
      const content = (version?: number) => JSON.stringify([textOf(design, version), picturesOf(design, version)]);
      const differs = approval !== null && content(approval.version) !== content();
      expect(changesSinceApproval(design).length > 0).toBe(differs);
      expect(changesToApprove(design)).toEqual(changesSinceApproval(design).filter(({ small }) => !small));
      expect(changesSinceApproval(approveText(design, currentVersion(design), AT))).toEqual([]);
    }),
  );
});

const lines = fc
  .array(fc.constantFrom('one', '- two', '### three', 'design-12'), { minLength: 1, maxLength: 4 })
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
      const criteria = criteriaOf(`## Goal\n\n- not this\n\n## Done when\n\n${all.join('\n')}`);
      expect(criteria).toEqual(all.filter((line) => line.startsWith('- ')).map((line) => line.slice(2)));
    }),
  );
});

it('moves an approval only forward, to a version that exists', () => {
  fc.assert(
    fc.property(history, fc.integer({ min: -1, max: 8 }), (item, wanted) => {
      const before = lastApproval(item)?.version ?? 0;
      const after = approveText(item, wanted, AT);
      const possible = wanted > before && wanted <= currentVersion(item);
      expect(lastApproval(after)?.version ?? 0).toBe(possible ? wanted : before);
      expect(after.versions).toEqual(item.versions);
      if (possible && wanted === currentVersion(item)) expect(changesSinceApproval(after)).toEqual([]);
    }),
  );
});

it('keeps the words of sections with the same title, also when another section is written', () => {
  const parts = fc.array(fc.record({ title: fc.constantFrom(...designSections), word: fc.constantFrom('red', 'green', 'blue') }), {
    maxLength: 6,
  });
  fc.assert(
    fc.property(parts, fc.constantFrom(...designSections), (all, section) => {
      const text = all.map(({ title, word }) => `## ${title}\n\n${word}`).join('\n\n');
      const wordsOf = (title: string) => all.filter((part) => part.title === title).map(({ word }) => word);
      const after = writeSection(text, section, 'new');
      for (const title of designSections) {
        expect(sectionBody(text, title)).toBe(wordsOf(title).join('\n\n'));
        expect(sectionBody(after, title)).toBe(title === section ? 'new' : wordsOf(title).join('\n\n'));
      }
    }),
  );
});
