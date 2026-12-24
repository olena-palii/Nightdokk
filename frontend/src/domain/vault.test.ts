import { describe, expect, it } from 'vitest';
import { formatNoteDate, isShownNote, noteTags, propertyKind, sectionOf } from './vault';

describe('vault', () => {
  it("knows a note's top folder and leaves out the vault's own folders", () => {
    expect(sectionOf('Discovery/video.md')).toBe('Discovery');
    expect(sectionOf('readme.md')).toBeNull();
    expect(isShownNote('_templates/discovery.md')).toBe(false);
    expect(isShownNote('Notes/_drafts/idea.md')).toBe(false);
  });

  it('tells dates, links, pictures, lists and empty values apart', () => {
    expect(propertyKind('created', '2026-12-18T21:40:00Z')).toBe('date');
    expect(propertyKind('link', 'https://example.com/post')).toBe('link');
    expect(propertyKind('image', 'https://example.com/cover')).toBe('image');
    expect(propertyKind('source', 'https://example.com/a.png')).toBe('image');
    expect(propertyKind('tags', ['ai'])).toBe('list');
    expect(propertyKind('author', [])).toBe('empty');
    expect(propertyKind('rating', null)).toBe('empty');
    expect(propertyKind('rating', 4)).toBe('number');
    expect(propertyKind('status', 'extracted')).toBe('text');
  });

  it('writes dates with the time when they have one, and reads tags with or without #', () => {
    expect(formatNoteDate('2026-12-18')).toBe('18 Dec 2026');
    expect(formatNoteDate('2026-12-18T21:40:00Z')).toBe('18 Dec 2026, 21:40');
    expect(noteTags({ tags: ['#ai', 'review'] })).toEqual(['ai', 'review']);
    expect(noteTags({ tags: 'ai, review' })).toEqual(['ai', 'review']);
  });
});
