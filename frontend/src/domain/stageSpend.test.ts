import { describe, expect, it } from 'vitest';
import { INITIAL_RUNS } from '@/mocks/mockData';
import { stageSpend } from './stageSpend';

describe('stageSpend', () => {
  it('charges the tokens of failed runs to the accepted changes of the same profile', () => {
    const rows = stageSpend(INITIAL_RUNS);
    for (const row of rows) {
      expect(row.tokensByStage.work + row.tokensByStage.checks + row.tokensByStage.agent_review).toBe(row.tokens);
      if (row.accepted > 0) expect(row.tokensPerAccepted).toBe(Math.round(row.tokens / row.accepted));
    }
    expect(rows.some((row) => row.finished > row.accepted)).toBe(true);
  });

  it('adds the minutes of every finished run, with the wait for the owner as its own part', () => {
    const rows = stageSpend(INITIAL_RUNS);
    for (const row of rows) {
      const { work, checks, agent_review: review, waiting } = row.minutesByPart;
      expect(work + checks + review + waiting).toBe(row.minutes);
      if (row.accepted > 0) expect(row.minutesPerAccepted).toBe(Math.round(row.minutes / row.accepted));
      else expect(row.minutesPerAccepted).toBeNull();
    }
    expect(rows.some((row) => row.minutesByPart.waiting > 0)).toBe(true);
  });

  it('lists the cheapest profile per accepted change first', () => {
    const costs = stageSpend(INITIAL_RUNS).flatMap((row) => (row.tokensPerAccepted === null ? [] : [row.tokensPerAccepted]));
    expect(costs).toEqual([...costs].sort((a, b) => a - b));
  });
});
