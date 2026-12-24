import { describe, expect, it } from 'vitest';
import { INITIAL_RUNS } from '@/mocks/mockData';
import { withPrDecision } from './runConversation';

describe('deciding a pull request', () => {
  it('finishes the run at the moment you merge it, so it heads the finished runs', () => {
    const run = INITIAL_RUNS.find((item) => item.id === 'run-103');
    expect(run && run.updatedMinAgo).toBeGreaterThan(0);
    expect(run && withPrDecision(run, { kind: 'approved' }).updatedMinAgo).toBe(0);
  });
});
