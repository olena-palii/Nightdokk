import { describe, expect, it } from 'vitest';
import { INITIAL_RUNS } from '@/mocks/mockData';
import { withPrDecision } from './runConversation';

describe('deciding a pull request', () => {
  it('finishes the run at the moment you merge it, so it heads the finished runs', () => {
    const run = INITIAL_RUNS.find((item) => item.id === 'run-103');
    expect(run && run.updatedMinAgo).toBeGreaterThan(0);
    expect(run && withPrDecision(run, { kind: 'approved' }).updatedMinAgo).toBe(0);
  });

  it.each([
    [{}, 'Merging develop and resolving the conflict'],
    [{ unavailableReason: 'GitHub did not answer' }, 'Working on your requested changes'],
    [{ state: 'draft' as const }, 'Working on your requested changes'],
  ])('says it resolves the conflict only when it can (%j)', (state, now) => {
    const run = INITIAL_RUNS.find((item) => item.id === 'run-115');
    if (!run?.pr) throw new Error('Missing the pull request of run-115');
    const conflicted = { ...run, base: 'develop', pr: { ...run.pr, conflict: true, ...state } };
    expect(withPrDecision(conflicted, { kind: 'changes_requested', comment: 'Rename the column' }).now).toBe(now);
  });
});
