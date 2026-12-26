import { expect, it } from 'vitest';
import { createRun } from '@/mocks/createRun';
import { dailyEnds, efficiencyMetrics, gateRoad, weekTrend } from './efficiency';
import type { Run, StageLoop } from './types';

const loop = (from: StageLoop['from'], byOwner?: true): StageLoop => ({
  from,
  to: 'implement',
  reason: 'Again',
  atMin: 1,
  ...(byOwner ? { byOwner } : {}),
});
const run = (id: string, overrides: Partial<Run>) =>
  createRun({
    id,
    projectId: 'acme-rocket',
    title: 'Launch',
    model: 'claude-sonnet-5-5',
    effort: 'medium',
    status: { state: 'completed' },
    stage: 'review',
    now: 'Done',
    branch: 'feat/launch',
    ...overrides,
  });

it('names the gate that sent each run back, your review apart from the agent review', () => {
  const { returns } = efficiencyMetrics([
    run('a', { loops: [loop('verify'), loop('ci')] }),
    run('b', { loops: [loop('review'), loop('review', true)] }),
  ]);
  expect(returns).toEqual({ checks: { times: 2, runs: 1 }, agent_review: { times: 1, runs: 1 }, review: { times: 1, runs: 1 } });
});

it('averages rounds and first-round successes over finished runs only', () => {
  const metrics = efficiencyMetrics([
    run('a', {}),
    run('b', { loops: [loop('verify')] }),
    run('c', { status: { state: 'running' }, loops: [loop('verify'), loop('verify')] }),
  ]);
  expect(metrics).toMatchObject({ runs: 3, finished: 2, firstRound: 1, avgRounds: 1.5 });
});

it('gives each gate its share of all returns, splits Checks by condition and counts the returns before your review', () => {
  const { gates, returns, beforeYou, checks } = gateRoad([
    run('a', { loops: [loop('verify'), loop('verify'), { ...loop('ci'), unmet: 'conflict' }] }),
    run('b', { loops: [{ ...loop('ci'), unmet: 'comments' }, loop('review')] }),
    run('c', { loops: [loop('review', true)] }),
    run('d', { loops: [loop('review'), { ...loop('ci'), unmet: 'comments' }, { ...loop('ci'), unmet: 'comments' }] }),
    run('e', { loops: [loop('review')] }),
  ]);
  expect(gates).toEqual([
    { gate: 'checks', times: 6, share: 0.6 },
    { gate: 'agent_review', times: 3, share: 0.3 },
    { gate: 'review', times: 1, share: 0.1 },
  ]);
  expect(checks).toEqual({ ci: 2, conflict: 1, comments: 3 });
  expect([returns, beforeYou]).toEqual([10, 9]);
});

it('gives no shares when no gate sent anything back', () => {
  const { gates, returns } = gateRoad([run('a', {})]);
  expect(returns).toBe(0);
  expect(gates.map((stop) => stop.share)).toEqual([null, null, null]);
});

it('splits this week from the week before by the day each run last moved', () => {
  const { now, before } = weekTrend([
    run('a', { updatedMinAgo: 60 }),
    run('b', { updatedMinAgo: 8 * 1440 }),
    run('c', { updatedMinAgo: 20 * 1440 }),
  ]);
  expect([now.runs, before.runs]).toEqual([1, 1]);
});

it('counts the minutes from each question to its reply, and up to now while a run still waits', () => {
  const events: Run['events'] = [
    { atMin: 10, kind: 'ask', label: 'Which file?' },
    { atMin: 25, kind: 'reply', label: 'The first' },
  ];
  const answered = run('a', { events, updatedMinAgo: 40 });
  const waiting = run('b', { status: { state: 'waiting_input', reason: 'question' }, events, updatedMinAgo: 40 });
  expect(efficiencyMetrics([answered]).waitMinutes).toBe(15);
  expect(efficiencyMetrics([answered, waiting]).waitMinutes).toBe(70);
});

it('puts each finished run on the day it ended', () => {
  const ends = dailyEnds(
    [
      run('a', { updatedMinAgo: 60 }),
      run('b', { updatedMinAgo: 1440, loops: [loop('verify')] }),
      run('c', { updatedMinAgo: 2 * 1440, status: { state: 'failed' } }),
      run('d', { updatedMinAgo: 3 * 1440 }),
    ],
    3,
  );
  expect(ends).toEqual([
    { day: '2026-12-11', firstRound: 0, sentBack: 0, failed: 1 },
    { day: '2026-12-12', firstRound: 0, sentBack: 1, failed: 0 },
    { day: '2026-12-13', firstRound: 1, sentBack: 0, failed: 0 },
  ]);
});
