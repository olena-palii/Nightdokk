const FILES = import.meta.glob<string>('./emoji/*.svg', { eager: true, query: '?url&no-inline', import: 'default' });
const COLOR_MARK = 'fe0f';

export function emojiDrawing(emoji: string): string | undefined {
  const codes = Array.from(emoji, (char) => char.codePointAt(0)?.toString(16)).filter((code) => code !== COLOR_MARK);
  return FILES[`./emoji/${codes.join('-')}.svg`];
}
