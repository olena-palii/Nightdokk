import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { EMOJI_GROUPS, emojiFor, findEmojis, typedEmoji } from './emojis';

const all = EMOJI_GROUPS.flatMap(({ emojis }) => emojis);
const anyEmoji = fc.constantFrom(...all);

describe('emojis', () => {
  it('lists every emoji once', () => {
    expect(new Set(all.map(({ emoji }) => emoji)).size).toBe(all.length);
  });

  it('finds an emoji by the start of any of its words', () => {
    fc.assert(
      fc.property(anyEmoji, fc.nat(), fc.integer({ min: 1, max: 20 }), ({ emoji, words }, index, length) => {
        const list = words.split(' ');
        const start = (list[index % list.length] ?? '').slice(0, length);
        expect(findEmojis(start).flatMap(({ emojis }) => emojis.map((item) => item.emoji))).toContain(emoji);
      }),
    );
  });

  it('takes a whole emoji out of typed text, and nothing out of plain text', () => {
    fc.assert(
      fc.property(anyEmoji, fc.stringMatching(/^[a-z0-9 #*]{0,8}$/), ({ emoji }, text) => {
        expect(typedEmoji(`${text} ${emoji}`)).toBe(emoji);
        expect(typedEmoji(text)).toBeNull();
      }),
    );
    expect(typedEmoji('🇺🇦')).toBe('🇺🇦');
    expect(typedEmoji('👩‍💻')).toBe('👩‍💻');
    expect(typedEmoji('step 1️⃣')).toBe('1️⃣');
  });

  it('gives a new manager an emoji that no other manager has', () => {
    fc.assert(
      fc.property(fc.string(), fc.subarray(all, { maxLength: all.length - 1 }), (name, taken) => {
        const used = taken.map(({ emoji }) => emoji);
        expect(used).not.toContain(emojiFor(name, used));
      }),
    );
    expect(emojiFor('Phone layout', [])).toBe('📱');
  });
});
