import { describe, expect, it } from 'vitest';
import { obsidianOpenUrl } from './obsidianUrl';

describe('obsidianOpenUrl', () => {
  it('opens the vault when no file is given', () => {
    expect(obsidianOpenUrl('My Vault')).toBe('obsidian://open?vault=My%20Vault');
  });

  it('encodes the vault-relative file path', () => {
    expect(obsidianOpenUrl('Notes', 'Projects/R&D + more/what next?.md')).toBe(
      'obsidian://open?vault=Notes&file=Projects%2FR%26D%20%2B%20more%2Fwhat%20next%3F.md',
    );
  });
});
