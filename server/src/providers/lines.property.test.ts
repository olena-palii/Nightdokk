import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { ProviderEvent } from '../core/providers.ts';
import { parseLine, warningFor } from './lines.ts';

const Line = z.object({ type: z.string() });
const read = (_: string, { type }: z.output<typeof Line>): ProviderEvent[] => [{ kind: 'tool_call', name: type, running: true }];

const freeText = fc.string({ unit: 'binary' });
const labels = fc.record({ type: freeText, event: freeText, subtype: freeText }, { requiredKeys: [] });
const nestedLabels = fc.record(
  {
    item: fc.record({ type: freeText }),
    step_update: fc.record({ step_type: freeText }),
    result: fc.record({ status: freeText }),
  },
  { requiredKeys: [] },
);
const LONGEST = 'a'.repeat(40);
const longest = JSON.stringify({
  type: LONGEST,
  event: LONGEST,
  subtype: LONGEST,
  item: { type: LONGEST },
  step_update: { step_type: LONGEST },
  result: { status: LONGEST },
});

describe('lines of an agent', () => {
  it('a shape never carries free text', () => {
    const objects = fc.oneof(fc.dictionary(freeText, freeText), labels, nestedLabels);
    fc.assert(
      fc.property(
        fc.oneof(
          freeText,
          objects.map((value) => JSON.stringify(value)),
        ),
        (line) => {
          const parts = warningFor(line).shape.split('/');
          expect(parts.length).toBeLessThanOrEqual(6);
          for (const part of parts) expect(part).toMatch(/^[A-Za-z0-9_.-]{1,40}$/);
        },
      ),
      { examples: [[longest]] },
    );
  });

  it('plain text has one shape', () => {
    fc.assert(
      fc.property(freeText, (text) => {
        expect(warningFor(`!${text}`).shape).toBe('non_json');
      }),
    );
  });

  it('lines of one type share a shape', () => {
    fc.assert(
      fc.property(freeText, fc.integer(), (name, value) => {
        const line = (number: number): string => JSON.stringify({ type: `kind${name}`, value: number });
        expect(warningFor(line(value))).toEqual(warningFor(line(value + 1)));
      }),
    );
  });

  it('a line of the expected shape is read', () => {
    fc.assert(
      fc.property(freeText, (name) => {
        expect(parseLine(JSON.stringify({ type: name }), Line, read)).toEqual(read('', { type: name }));
      }),
    );
  });

  it('any other line is reported unless it is blank', () => {
    const broken = fc.constantFrom('{', '{}', '{"type": 1}', '{"type": null}', '{"type": "a"');
    const other = freeText.filter((text) => !text.trimStart().startsWith('{'));
    fc.assert(
      fc.property(fc.oneof(other, broken), (text) => {
        expect(parseLine(text, Line, read)).toEqual(text.trim() === '' ? [] : [warningFor(text)]);
      }),
      { examples: [[''], ['  \n']] },
    );
  });

  it.each([
    ['[1]', 'array'],
    ['"text"', 'string'],
    ['7.5', 'number'],
    ['true', 'boolean'],
    ['null', 'null'],
    ['{}', 'object_without_type'],
  ])('names the kind of %s', (line, shape) => {
    expect(warningFor(line, 'detail')).toEqual({ kind: 'warning', shape: `${shape} detail` });
  });
});
