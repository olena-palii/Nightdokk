import { describe, expect, it } from 'vitest';
import { createRun } from '@/mocks/createRun';
import { compareGroups, MIN_COMPARED_RUNS, type GroupShares, type ComparisonAxisId } from './groupComparison';
import type { Run } from './types';

let next = 0;
function run(group: string, overrides: Partial<Run> = {}): Run {
  next += 1;
  return createRun({
    id: `${group}-${String(next)}`,
    projectId: 'acme-rocket',
    title: 'Paint the launch button',
    model: 'claude-sonnet',
    effort: 'medium',
    status: { state: 'completed' },
    stage: 'review',
    now: 'Merged',
    branch: 'feat/launch-button',
    budget: { unit: 'usd', max: 2 },
    steps: [
      {
        id: 's1',
        stage: 'implement',
        label: 'Paint',
        model: 'claude-sonnet',
        modelVersion: null,
        effort: 'medium',
        agent: 'coder',
        state: 'done',
        attempts: 1,
        minutes: 5,
        tokens: 1000,
        costUsd: 1,
      },
    ],
    ...overrides,
  });
}

const groupOf = (item: Run) => item.id.split('-')[0] ?? '';
const share = (item: GroupShares | undefined, axis: ComparisonAxisId) => item?.shares.find((entry) => entry.axis === axis);
const sentBack = (from: 'verify' | 'review', byOwner?: true) => ({
  from,
  to: 'implement' as const,
  reason: 'Try again',
  atMin: 5,
  ...(byOwner ? { byOwner } : {}),
});

describe('compareAgents', () => {
  it('gives each axis as the runs that did well over the finished runs judged on it', () => {
    const runs = [
      run('Cove'),
      run('Cove', { loops: [sentBack('verify')] }),
      run('Cove', { loops: [sentBack('review')], events: [{ atMin: 2, kind: 'ask', label: 'Which colour?' }] }),
      run('Cove', { loops: [sentBack('review', true)], budget: { unit: 'usd', max: 0.5 } }),
    ];
    const [cove] = compareGroups(runs, groupOf).compared;
    expect(cove?.finished).toBe(4);
    expect(share(cove, 'checks')).toEqual({ axis: 'checks', good: 3, of: 4, share: 0.75 });
    expect(share(cove, 'agent_review')).toMatchObject({ good: 2, of: 4 });
    expect(share(cove, 'owner')).toMatchObject({ good: 3, of: 4 });
    expect(share(cove, 'no_ask')).toMatchObject({ good: 3, of: 4 });
    expect(share(cove, 'budget')).toMatchObject({ good: 3, of: 4 });
  });

  it('counts a failed run as not passing the gate it failed in, nor any after it', () => {
    const runs = [run('Fern'), run('Fern'), run('Fern', { status: { state: 'failed' }, stage: 'verify' })];
    const [fern] = compareGroups(runs, groupOf).compared;
    expect(share(fern, 'checks')).toMatchObject({ good: 2, of: 3 });
    expect(share(fern, 'agent_review')).toMatchObject({ good: 2, of: 3 });
    expect(share(fern, 'owner')).toMatchObject({ good: 2, of: 3 });
  });

  it('leaves out of an axis the runs it cannot judge: waiting for you, without a budget, or skipping the gate', () => {
    const runs = [
      run('Nori', {
        pr: {
          number: 1,
          title: 'Paint',
          state: 'open',
          checks: { passed: 1, failed: 0, pending: 0 },
          review: 'awaiting_you',
          conflict: false,
          unresolvedComments: 0,
          unavailableReason: null,
        },
      }),
      run('Nori', { budget: null }),
      run('Nori', { skippedStages: ['review'] }),
    ];
    const [nori] = compareGroups(runs, groupOf).compared;
    expect(share(nori, 'owner')?.of).toBe(2);
    expect(share(nori, 'budget')?.of).toBe(2);
    expect(share(nori, 'agent_review')?.of).toBe(2);
  });

  it('only counts runs that ended on their own', () => {
    const runs = [
      run('Orbit'),
      run('Orbit'),
      run('Orbit'),
      run('Orbit', { status: { state: 'running' } }),
      run('Orbit', { status: { state: 'cancelled' } }),
    ];
    expect(compareGroups(runs, groupOf).compared[0]?.finished).toBe(3);
  });

  it(`lists a group with fewer than ${String(MIN_COMPARED_RUNS)} finished runs without comparing it`, () => {
    const runs = [run('Bolt'), run('Bolt'), run('Moss'), run('Moss'), run('Moss')];
    const { compared, tooFew } = compareGroups(runs, groupOf, ['Bolt', 'Moss', 'Dusk']);
    expect(compared.map((item) => item.group)).toEqual(['Moss']);
    expect(tooFew).toEqual([
      { group: 'Bolt', finished: 2 },
      { group: 'Dusk', finished: 0 },
    ]);
  });

  it('compares nobody when there are no runs', () => {
    expect(compareGroups([], groupOf)).toEqual({ compared: [], tooFew: [] });
  });

  it('has no share on an axis no run could be judged on', () => {
    const runs = [run('Rune', { budget: null }), run('Rune', { budget: null }), run('Rune', { budget: null })];
    expect(share(compareGroups(runs, groupOf).compared[0], 'budget')).toEqual({ axis: 'budget', good: 0, of: 0, share: null });
  });
});
