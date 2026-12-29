import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { changedIn, coverageOf, lineAt, placesOf, withoutBullet } from './designLines';

const COVERED = ['Design', 'Guarantees', 'Acceptance criteria'];
const SECTIONS = ['Goal', 'Design', 'Out of scope', 'Guarantees', 'Accepted limits', 'Acceptance criteria', 'Notes'];

interface Bullet {
  section: string;
  text: string;
}

const bulletsOf = fc
  .tuple(...SECTIONS.map(() => fc.array(fc.constantFrom('- one', '- two', '- three'), { maxLength: 3 })))
  .map((lists) => lists.flatMap((list, index) => list.map((text): Bullet => ({ section: SECTIONS[index] ?? '', text }))));

const textOf = (bullets: readonly Bullet[]) =>
  SECTIONS.map((name) =>
    [`## ${name}`, '', ...bullets.flatMap(({ section, text }) => (section === name ? [text] : [])), ''].join('\n'),
  ).join('\n');

const named = ({ section, text }: Bullet) => `${section}: ${text}`;

const written = fc
  .record({
    versions: fc.array(bulletsOf, { minLength: 1, maxLength: 4 }),
    seed: fc.array(fc.tuple(fc.nat(), fc.nat()), { maxLength: 5 }),
  })
  .map(({ versions, seed }) => {
    const texts = versions.map(textOf);
    const links = seed.flatMap(([atVersion, atBullet], index) => {
      const version = atVersion % versions.length;
      const bullets = versions[version] ?? [];
      const at = atBullet % Math.max(bullets.length, 1);
      const bullet = bullets[at];
      const lines = (texts[version] ?? '').split('\n').flatMap((line, number) => (line.startsWith('- ') ? [number + 1] : []));
      return bullet ? [{ ticket: `T-${String(index)}`, version: version + 1, line: lines[at] ?? 0, bullet }] : [];
    });
    const design = {
      versions: texts.map((text) => ({ text, author: 'You', reason: '', at: '' })),
      waves: [{ tasks: links.map(({ ticket, version, line }) => ({ ticket, source: { version, lines: [line] } })) }],
    };
    const changeOf = ({ version, bullet }: { version: number; bullet: Bullet }) => {
      const missing = versions.slice(version).findIndex((later) => !later.map(named).includes(named(bullet)));
      return missing < 0 ? null : version + missing + 1;
    };
    return { design, versions, links: links.map((link) => ({ ...link, changedIn: changeOf(link) })) };
  });

describe('the places in a design that tasks come from', () => {
  it('finds the first version whose section has lost the line, and none while every later version has it', () => {
    fc.assert(
      fc.property(written, ({ design, links }) => {
        expect(design.waves.flatMap(({ tasks }) => tasks.flatMap(placesOf))).toEqual(links.map(({ version, line }) => ({ version, line })));
        for (const link of links) {
          expect(lineAt(design, link)).toBe(link.bullet.text);
          expect(changedIn(design, link)).toBe(link.changedIn);
        }
      }),
    );
  });

  it('lists every point of the covered sections once, each with its own tasks, and every task whose line changed', () => {
    fc.assert(
      fc.property(written, ({ design, versions, links }) => {
        const points = new Set((versions.at(-1) ?? []).filter(({ section }) => COVERED.includes(section)).map(named));
        const expected = [...points].map((point) => ({
          point,
          tickets: links.filter((link) => link.changedIn === null && named(link.bullet) === point).map(({ ticket }) => ticket),
        }));
        const moved = links.flatMap(({ ticket, changedIn: version }) => (version === null ? [] : [{ ticket, version }]));
        const coverage = coverageOf(design);
        if (links.length === 0) {
          expect(coverage).toBeNull();
          return;
        }
        expect(coverage?.points.map((point) => ({ point: named(point), tickets: point.tickets }))).toEqual(expected);
        expect(coverage?.moved.map(({ ticket, changedIn: version }) => ({ ticket, version }))).toEqual(moved);
      }),
    );
  });

  it('shows a point without its list mark', () => {
    expect(withoutBullet('- One - two')).toBe('One - two');
  });
});
