import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { changedIn, lineAt, withoutBullet } from './designLines';

const text = fc
  .uniqueArray(fc.constantFrom('one', 'two', 'three', 'four'), { minLength: 1 })
  .map((points) => `## Design\n\n${points.map((point) => `- ${point}`).join('\n')}`);
const opened = fc
  .record({ texts: fc.array(text, { minLength: 1, maxLength: 4 }), atVersion: fc.nat(), atLine: fc.nat() })
  .map(({ texts, atVersion, atLine }) => {
    const version = (atVersion % texts.length) + 1;
    const lines = (texts[version - 1] ?? '').split('\n');
    return {
      design: { versions: texts.map((item) => ({ text: item, author: 'You', reason: '', at: '' })) },
      place: { version, line: (atLine % lines.length) + 1 },
      line: lines[atLine % lines.length] ?? '',
    };
  });

describe('the lines of a design that a task comes from', () => {
  it('reads the line of the exact version', () => {
    fc.assert(
      fc.property(opened, ({ design, place, line }) => {
        expect(lineAt(design, place)).toBe(line);
      }),
    );
  });

  it('finds the first version without the line, and none while every later version has it', () => {
    fc.assert(
      fc.property(opened, ({ design, place, line }) => {
        const later = design.versions.slice(place.version).map((version) => version.text.split('\n').includes(line));
        const first = later.indexOf(false);
        expect(changedIn(design, place)).toBe(first < 0 ? null : place.version + first + 1);
      }),
    );
  });

  it('shows a point without its list mark', () => {
    expect(withoutBullet('- One - two')).toBe('One - two');
  });
});
