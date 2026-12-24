import { describe, expect, it } from 'vitest';
import { cohortColours } from './cohortName';
import { EMPTY_COHORT_FILTER } from './cohortTypes';

const claude = { ...EMPTY_COHORT_FILTER, provider: 'claude' } as const;
const codex = { ...EMPTY_COHORT_FILTER, provider: 'codex' } as const;

describe('cohortColours', () => {
  it('keeps each provider in its own colour whichever side it is on', () => {
    const [claudeColour, codexColour] = cohortColours(claude, codex);
    expect(claudeColour).not.toBe(codexColour);
    expect(cohortColours(codex, claude)).toEqual([codexColour, claudeColour]);
    expect(cohortColours({ ...EMPTY_COHORT_FILTER, model: 'gpt-6.2-sol' }, claude)).toEqual([codexColour, claudeColour]);
  });
});
