import { expect, it } from 'vitest';
import { chanceOfLuck, confidenceOf, oddsText, roundsForClearSweep } from './blindConfidence';

it('calls a chance of up to 5 percent a clear win', () => {
  expect(confidenceOf(0.05)).toBe('clear');
  expect(confidenceOf(0.0501)).toBe('likely');
});

it('calls a chance of up to 20 percent likely better and anything above too close', () => {
  expect(confidenceOf(0.2)).toBe('likely');
  expect(confidenceOf(0.2001)).toBe('unsure');
});

it('counts a sweep by any version as the luck of a sweep', () => {
  expect(chanceOfLuck(3, 3, 2)).toBeCloseTo(0.25);
  expect(chanceOfLuck(1, 3, 2)).toBe(1);
});

it('needs six rounds for a clear sweep between two versions and four between more', () => {
  expect([2, 3, 4].map(roundsForClearSweep)).toEqual([6, 4, 4]);
});

it('says how often a result comes up by luck', () => {
  expect(oddsText(0.25)).toBe('about 1 time in 4');
  expect(oddsText(1)).toBe('more often than not');
});
