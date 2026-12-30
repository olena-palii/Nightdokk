import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { EMOJI_GROUPS } from '@/domain/emojis';
import { Portrait } from './Portrait';

const drawingOf = (emoji: string) =>
  render(<Portrait emoji={emoji} />)
    .container.querySelector('img')
    ?.getAttribute('src');

describe('Portrait', () => {
  it('has a drawing of its own for every emoji of the picker', () => {
    const emojis = EMOJI_GROUPS.flatMap((group) => group.emojis.map(({ emoji }) => emoji));
    expect(emojis.length).toBeGreaterThan(100);
    expect(emojis.filter((emoji) => !drawingOf(emoji))).toEqual([]);
    expect(new Set(emojis.map(drawingOf)).size).toBe(emojis.length);
  });

  it('shows an emoji without a drawing as text', () => {
    const { container } = render(<Portrait emoji="🇺🇦" />);
    expect(container.querySelector('img')).toBeNull();
    expect(container).toHaveTextContent('🇺🇦');
  });
});
