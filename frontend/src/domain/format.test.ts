import { describe, expect, it } from 'vitest';
import { formatTokens } from './format';

describe('formatTokens', () => {
  it('rounds a fraction to a whole number', () => {
    expect(formatTokens(313.0952380952367)).toBe('313');
    expect(formatTokens(999.6)).toBe('1k');
  });

  it('never shows an amount just under a million as thousands of thousands', () => {
    expect(formatTokens(999_600)).toBe('1.00M');
    expect(formatTokens(999_500)).toBe('1.00M');
    expect(formatTokens(999_400)).toBe('999k');
  });
});
