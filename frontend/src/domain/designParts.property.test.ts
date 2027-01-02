import fc from 'fast-check';
import { expect, it } from 'vitest';
import {
  MAX_PART_WORDS,
  MAX_PARTS,
  closingOf,
  comparedParts,
  introOf,
  isParted,
  partsOf,
  partsRefusal,
  picturesIn,
  withoutPictures,
  type VersionContent,
} from './designParts';
import { sectionsOf, type DesignPictures } from './designText';

const line = fc.constantFrom('one two three', 'four five', '- six seven', '![Shot](shot)', 'eight', '');
const body = fc.array(line, { maxLength: 4 }).map((lines) => lines.join('\n').trim());
const title = fc.constantFrom('Alpha', 'Beta', 'Gamma', 'Delta');
const part = fc.record({ title, body });
const picture = fc.constantFrom('a', 'b').map((cell) => ({ title: 'Shot', columns: ['C'], before: [], after: [[cell]] }));
const pictures: fc.Arbitrary<DesignPictures> = fc.option(picture, { nil: null }).map((shot): DesignPictures => (shot ? { shot } : {}));

const textWith = (intro: string, parts: readonly { title: string; body: string }[], risks: string) =>
  [
    intro && `## Goal\n\n${intro}`,
    parts.length > 0 && `## Design\n\n${parts.map((item) => `### ${item.title}\n\n${item.body}`).join('\n\n')}`,
    risks && `## Risks\n\n${risks}`,
  ]
    .filter(Boolean)
    .join('\n\n');

const version: fc.Arbitrary<VersionContent> = fc.record({
  text: fc.tuple(body, fc.array(part, { maxLength: 4 }), body).map(([intro, parts, risks]) => textWith(intro, parts, risks)),
  pictures,
});

const titlesOf = ({ text }: VersionContent) => [
  ...introOf(text).map(({ title: name }) => name ?? (partsOf(text).length === 0 ? 'Design' : 'Introduction')),
  ...partsOf(text).map(({ title: name }) => name),
  ...closingOf(text).map(({ title: name }) => name),
];

it('splits a design into parts with distinct titles, and keeps every other section', () => {
  fc.assert(
    fc.property(version, ({ text }) => {
      const parts = partsOf(text).map(({ title: name }) => name);
      expect(new Set(parts).size).toBe(parts.length);
      expect(isParted(text) || parts.length <= 1).toBe(true);
      const sections = sectionsOf(text)
        .map(({ title: name }) => name)
        .filter((name) => name !== 'Design');
      expect([...introOf(text), ...closingOf(text)].map(({ title: name }) => name).sort()).toEqual(sections.sort());
    }),
  );
});

it('accounts for every card of both versions once, and calls equal versions the same', () => {
  fc.assert(
    fc.property(version, version, (from, to) => {
      const compared = comparedParts(from, to);
      const after = compared.filter(({ change }) => change !== 'removed').map(({ title: name }) => name);
      expect(after).toEqual(titlesOf(to));
      const before = compared.filter(({ change }) => change !== 'new').map((item) => item.was ?? item.title);
      expect(before.sort()).toEqual(titlesOf(from).sort());
      expect(comparedParts(to, to).every(({ change }) => change === 'same')).toBe(true);
    }),
  );
});

it('calls a part renamed only when it kept most of its text or its picture', () => {
  fc.assert(
    fc.property(body, (text) => {
      fc.pre(withoutPictures(text) !== '');
      const from = { text: textWith('', [{ title: 'Alpha', body: text }], ''), pictures: {} };
      const to = { text: textWith('', [{ title: 'Beta', body: text }], ''), pictures: {} };
      expect(comparedParts(from, to)).toMatchObject([{ title: 'Beta', was: 'Alpha', change: 'renamed' }]);
      const other = { text: textWith('', [{ title: 'Beta', body: 'zulu yankee' }], ''), pictures: {} };
      expect(comparedParts(from, other).map(({ change }) => change)).toEqual(['removed', 'new']);
    }),
  );
});

it('refuses more than the allowed parts and words, but never a design without parts', () => {
  fc.assert(
    fc.property(fc.integer({ min: 1, max: 10 }), fc.integer({ min: 1, max: 130 }), (count, words) => {
      const parts = Array.from({ length: count }, (_, index) => ({ title: `P${String(index)}`, body: 'word '.repeat(words) }));
      const refused = count > MAX_PARTS || words > MAX_PART_WORDS;
      expect(partsRefusal(textWith('', parts, '')) !== null).toBe(refused);
      expect(partsRefusal(`## Design\n\n${'word '.repeat(words)}`)).toBeNull();
    }),
  );
});

it('finds pictures that stand on their own line', () => {
  fc.assert(
    fc.property(body, (text) => {
      expect(picturesIn(text).length).toBe(text.split('\n').filter((item) => item === '![Shot](shot)').length);
      expect(picturesIn(withoutPictures(text))).toEqual([]);
    }),
  );
});

it('refuses a change only for what it makes longer or adds', () => {
  fc.assert(
    fc.property(fc.integer({ min: 101, max: 130 }), (words) => {
      const long = { title: 'Long', body: 'word '.repeat(words).trim() };
      const text = textWith('', [long], '');
      expect(partsRefusal(textWith('A goal', [long], ''), text)).toBeNull();
      expect(partsRefusal(textWith('', [{ ...long, body: `${long.body} more` }], ''), text)).not.toBeNull();
      expect(partsRefusal(textWith('', [long, { title: 'New', body: 'word '.repeat(words) }], ''), text)).not.toBeNull();
    }),
  );
});

it('keeps the text of an idea the same when it moves under Design', () => {
  fc.assert(
    fc.property(fc.constantFrom('An idea.', 'Two lines\n\nof it.'), (idea) => {
      const from = { text: idea, pictures: {} };
      const to = { text: `## Goal\n\nFast\n\n## Design\n\n${idea}`, pictures: {} };
      expect(comparedParts(from, to).map(({ title, change }) => `${title} ${change}`)).toEqual(['Goal new', 'Design same']);
    }),
  );
});
