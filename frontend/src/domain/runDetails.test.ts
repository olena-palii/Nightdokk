import { describe, expect, it } from 'vitest';
import { tokenSum } from './orchestratorRuns';
import { stepSeconds } from './runDetails';

const START = '2026-01-01T10:00:00Z';
const at = (seconds: number) => Date.parse(START) + seconds * 1000;

describe('stepSeconds', () => {
  it('has no time for a step that has not started', () => {
    expect(stepSeconds({ started_at: null, finished_at: null }, at(5))).toBeNull();
  });

  it('counts up to now while the step works', () => {
    expect(stepSeconds({ started_at: START, finished_at: null }, at(75))).toBe(75);
  });

  it('stops at the finish time and ignores now', () => {
    expect(stepSeconds({ started_at: START, finished_at: '2026-01-01T10:00:20Z' }, at(900))).toBe(20);
  });

  it('never goes below zero when the clock is behind the start', () => {
    expect(stepSeconds({ started_at: START, finished_at: null }, at(-4))).toBe(0);
  });
});

describe('tokenSum', () => {
  it('adds input and output tokens', () => {
    expect(tokenSum({ input_tokens: 1200, output_tokens: 300 })).toBe(1500);
  });
});
