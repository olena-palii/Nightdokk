import { expect, it } from 'vitest';
import { createRun } from '@/mocks/createRun';
import { efficiencyMetrics, endsByPeriod, gateRoad, periodTrend } from './efficiency';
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
    model: 'claude-sonnet',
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

it('splits the latest day, 7 or 30 days from as many before by the day each run last moved', () => {
  const runs = [0, 1, 8, 20, 40].map((day) => run(String(day), { updatedMinAgo: day * 1440 + 60 }));
  const split = (days: number) => {
    const { now, before } = periodTrend(runs, days);
    return [now.runs, before.runs];
  };
  expect([1, 7, 30].map(split)).toEqual([
    [1, 1],
    [2, 1],
    [4, 1],
  ]);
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

it('puts each finished run in the day, week or month it ended', () => {
  const runs = [
    run('a', { updatedMinAgo: 60 }),
    run('b', { updatedMinAgo: 1440, loops: [loop('verify')] }),
    run('c', { updatedMinAgo: 7 * 1440, status: { state: 'failed' } }),
    run('d', { updatedMinAgo: 13 * 1440 }),
  ];
  const days = endsByPeriod(runs, 'day');
  expect(days).toHaveLength(14);
  expect(days.slice(-2)).toMatchObject([
    { start: '2026-12-12', firstRound: 0, sentBack: 1, failed: 0 },
    { start: '2026-12-13', firstRound: 1, sentBack: 0, failed: 0 },
  ]);
  expect(endsByPeriod(runs, 'week').slice(-2)).toMatchObject([
    { start: '2026-11-30', end: '2026-12-06', firstRound: 1, sentBack: 0, failed: 1 },
    { start: '2026-12-07', end: '2026-12-13', firstRound: 1, sentBack: 1, failed: 0 },
  ]);
  expect(endsByPeriod(runs, 'month').slice(-2)).toMatchObject([
    { start: '2026-11-01', end: '2026-11-30', firstRound: 1, sentBack: 0, failed: 0 },
    { start: '2026-12-01', end: '2026-12-13', firstRound: 1, sentBack: 1, failed: 1 },
  ]);
});
