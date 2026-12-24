import { describe, expect, it } from 'vitest';
import { COMPARISON_AXES } from '@/domain/groupComparison';
import { AXIS_WORDS } from './ScoreRadar';

describe('the names of the two review axes', () => {
  it('say who reviews, as the gates do everywhere else', () => {
    expect(AXIS_WORDS.agent_review).toBe('Agent review');
    expect(AXIS_WORDS.owner).toBe('Your review');
    expect(COMPARISON_AXES.agent_review.short).toBe('Agent review, 1st round');
    expect(COMPARISON_AXES.owner.short).toBe('Your review, no changes');
  });
});

describe('the order of the axes', () => {
  it('goes clockwise from the top: no asks, budget, checks, agent review, your review', () => {
    expect(Object.keys(COMPARISON_AXES)).toEqual(['no_ask', 'budget', 'checks', 'agent_review', 'owner']);
  });
});
