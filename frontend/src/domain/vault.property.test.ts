import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { formatNoteDate, isShownNote, noteDate, noteTags, propertyKind, sectionOf, type NotePropertyValue } from './vault';

const segment = fc.constantFrom('runs', 'ideas', '_templates', '.obsidian', 'note.md');
const path = fc.array(segment, { minLength: 1, maxLength: 4 }).map((parts) => parts.join('/'));
const word = fc.stringMatching(/^[a-z][a-z0-9/-]{0,8}$/);
const day = fc.date({ min: new Date('1000-01-01'), max: new Date('9999-12-31'), noInvalidDate: true });
const value: fc.Arbitrary<NotePropertyValue> = fc.oneof(
  fc.constant(null),
  fc.string(),
  fc.double(),
  fc.boolean(),
  fc.array(fc.string()),
  day.map((date) => date.toISOString()),
  fc.webUrl(),
);

describe('vault notes', () => {
  it('puts a note in the first folder of its path and hides it when any folder is private', () => {
    fc.assert(
      fc.property(path, (notePath) => {
        const parts = notePath.split('/');
        expect(sectionOf(notePath)).toBe(parts.length > 1 ? parts[0] : null);
        expect(isShownNote(notePath)).toBe(parts.slice(0, -1).every((name) => !/^[._]/.test(name)));
      }),
    );
  });

  it('gives every property a kind that fits its value', () => {
    fc.assert(
      fc.property(fc.constantFrom('created', 'Date', 'cover', 'source', 'tags'), value, (key, item) => {
        const kind = propertyKind(key, item);
        const isEmpty = item === null || item === '' || (Array.isArray(item) && item.length === 0);
        expect(kind === 'empty').toBe(isEmpty);
        expect(kind === 'list').toBe(Array.isArray(item) && item.length > 0);
        expect(kind === 'number').toBe(typeof item === 'number');
        expect(kind === 'checkbox').toBe(typeof item === 'boolean');
        if (kind === 'date' || kind === 'link' || kind === 'image' || kind === 'text') expect(typeof item).toBe('string');
      }),
    );
  });

  it('writes a date with its own day, year and time, and leaves other text as it is', () => {
    fc.assert(
      fc.property(day, (date) => {
        const iso = date.toISOString();
        const written = formatNoteDate(iso);
        expect(written.startsWith(`${String(date.getUTCDate())} `)).toBe(true);
        expect(written.endsWith(` ${String(date.getUTCFullYear())}, ${iso.slice(11, 16)}`)).toBe(true);
        expect(formatNoteDate(iso.slice(0, 10))).toBe(written.slice(0, -7));
      }),
    );
    fc.assert(
      fc.property(
        fc.string().filter((text) => !/^\d{4}-\d{2}-\d{2}/.test(text)),
        (text) => {
          expect(formatNoteDate(text)).toBe(text);
        },
      ),
    );
  });

  it('reads the same tags from a list or a line of text, with or without the hash', () => {
    fc.assert(
      fc.property(fc.array(fc.record({ word, hash: fc.constantFrom('', '#') }), { maxLength: 6 }), (entries) => {
        const written = entries.map((entry) => entry.hash + entry.word);
        const words = entries.map((entry) => entry.word);
        expect(noteTags({ tags: written })).toEqual(words);
        expect(noteTags({ tags: written.join(', ') })).toEqual(words);
      }),
    );
  });

  it('dates a note by a readable updated value first, then by created', () => {
    const stamp = fc.oneof(
      day.map((date) => date.toISOString()),
      fc.constantFrom('soon', ''),
      fc.constant(null),
    );
    fc.assert(
      fc.property(stamp, stamp, (updated, created) => {
        const readable = [updated, created].filter((item) => item !== null && !Number.isNaN(Date.parse(item)));
        expect(noteDate({ updated, created })).toBe(readable[0] ?? null);
      }),
    );
  });
});
