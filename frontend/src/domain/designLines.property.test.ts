import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { changedIn, coverageOf, lineAt, placesOf, pointsOf, withoutBullet } from './designLines';

const point = fc.constantFrom('one', 'two', 'three', 'four');
const text = fc
  .record({ goal: fc.array(point), design: fc.uniqueArray(point), criteria: fc.uniqueArray(point) })
  .map(({ goal, design, criteria }) => {
    const list = (items: readonly string[], end = '') => items.map((item) => `- ${item}${end}`).join('\n');
    return `## Goal\n\n${list(goal, '!')}\n\n## Design\n\n${list(design)}\n\n## Acceptance criteria\n\n${list(criteria, '.')}`;
  });
const design = fc
  .record({ texts: fc.array(text, { minLength: 1, maxLength: 4 }), seed: fc.array(fc.tuple(fc.nat(), fc.nat()), { maxLength: 5 }) })
  .map(({ texts, seed }) => ({
    versions: texts.map((item) => ({ text: item, author: 'You', reason: '', at: '' })),
    waves: [
      {
        tasks: seed.map(([atVersion, atLine], index) => {
          const version = (atVersion % texts.length) + 1;
          const lines = (texts[version - 1] ?? '').split('\n');
          const bullets = lines.flatMap((line, i) => (line.startsWith('- ') ? [i + 1] : []));
          const line = bullets[atLine % Math.max(bullets.length, 1)];
          return { ticket: `T-${String(index)}`, source: { version, lines: line === undefined ? [] : [line] } };
        }),
      },
    ],
  }));

describe('the places in a design that tasks come from', () => {
  it('finds the first version without the line, and none while every later version has it', () => {
    fc.assert(
      fc.property(design, (item) => {
        for (const place of item.waves.flatMap(({ tasks }) => tasks).flatMap(placesOf)) {
          const line = lineAt(item, place);
          const later = item.versions.slice(place.version).map((version) => version.text.split('\n').includes(line));
          const first = later.indexOf(false);
          expect(changedIn(item, place)).toBe(first < 0 ? null : place.version + first + 1);
        }
      }),
    );
  });

  it('lists every point of the current text once, and never loses a task', () => {
    fc.assert(
      fc.property(design, (item) => {
        const coverage = coverageOf(item);
        const places = item.waves.flatMap(({ tasks }) => tasks).flatMap(placesOf);
        if (!coverage) {
          expect(places).toEqual([]);
          return;
        }
        const current = item.versions.at(-1)?.text ?? '';
        expect(coverage.points.map((shown) => shown.text)).toEqual(pointsOf(current));
        expect(coverage.points.some((shown) => shown.text.endsWith('!'))).toBe(false);
        const kept = places.filter((place) => changedIn(item, place) === null);
        expect(coverage.moved).toHaveLength(places.length - kept.length);
        for (const place of kept) {
          const line = lineAt(item, place);
          if (!line.endsWith('!')) expect(coverage.points.find((shown) => shown.text === line)?.tickets.length).toBeGreaterThan(0);
        }
      }),
    );
  });

  it('shows a point without its list mark', () => {
    expect(withoutBullet('- One - two')).toBe('One - two');
  });
});
