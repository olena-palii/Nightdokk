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

it('finds the gate that stops the largest share of the runs that reached it, with its commonest reason', () => {
  const lint = (reason: string): StageLoop => ({ from: 'verify', to: 'implement', reason, atMin: 1 });
  const { gates, weakest } = gateRoad([
    run('a', { loops: [lint('Lint: unused import'), lint('Lint: missing semicolon')] }),
    run('b', { loops: [lint('Unit test: off by one')] }),
    run('c', { loops: [loop('review')] }),
    run('d', {}),
  ]);
  expect(gates.find((stop) => stop.gate === 'checks')).toMatchObject({
    reached: 4,
    sentBack: 2,
    times: 3,
    reason: { text: 'Lint', count: 2 },
  });
  expect(gates.find((stop) => stop.gate === 'agent_review')).toMatchObject({ reached: 4, sentBack: 1 });
  expect(weakest).toBe('checks');
});

it('names no weakest gate when no gate sent anything back', () => {
  expect(gateRoad([run('a', {})]).weakest).toBeNull();
  expect(gateRoad([]).gates.every((stop) => stop.share === null)).toBe(true);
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
