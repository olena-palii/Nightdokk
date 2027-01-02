import { describe, expect, it } from 'vitest';
import { createRun } from '@/mocks/createRun';
import { INITIAL_RUNS } from '@/mocks/mockData';
import { RUN_STAGES } from './orchestratorRuns';
import { flowStage, roundSummary, pipelineTrack, runSignal, stageName, stageTrack, stepName } from './stages';
import type { Run } from './types';

function run(seed: Pick<Run, 'status' | 'stage'> & Partial<Run>): Run {
  return createRun({
    id: 'run-1',
    projectId: 'nightdokk',
    title: 'Example',
    model: 'claude-sonnet',
    effort: 'medium',
    branch: 'fix/example',
    now: '',
    ...seed,
  });
}

const states = (value: Run) => stageTrack(value).map((item) => item.state);

describe('stageTrack', () => {
  it('shows every stage empty while queued, even when one will be skipped', () =>
    expect(new Set(states(run({ status: { state: 'queued' }, stage: 'review', skippedStages: ['review'] })))).toEqual(
      new Set(['not_started']),
    ));

  it('shows every stage empty while the plan is made, and starts the track once the work does', () => {
    const working = run({ status: { state: 'running' }, stage: 'work' });
    const planning: Run = { ...working, planning: { state: 'thinking', answers: [] } };
    const tracks = (value: Run) => [states(value)[0], pipelineTrack(value)[0]?.state];
    expect(tracks(planning)).toEqual(['not_started', 'not_started']);
    expect(tracks(working)).toEqual(['working', 'working']);
    expect([stageName(planning), stepName(planning)]).toEqual(['Planning', 'Planning']);
    expect([stageName(working), stepName(working)]).toEqual(['Work', 'Work']);
  });

  it('empties later stages and counts attempts after verify sends the run back', () => {
    const sentBack = run({
      status: { state: 'running' },
      stage: 'work',
      loops: [
        { from: 'verify', to: 'work', reason: '', atMin: 3 },
        { from: 'verify', to: 'work', reason: '', atMin: 6 },
      ],
    });
    expect(states(sentBack)).toEqual(['working', 'not_started', 'not_started', 'not_started']);
    expect(stageTrack(sentBack).map((item) => item.attempt)).toEqual([3, 1, 1, 1]);
    expect(pipelineTrack(sentBack).map((item) => item.state)).toEqual(['working', 'not_started', 'not_started', 'not_started']);
  });

  it('says No review where no review step fitted', () => {
    const pr = {
      number: 7,
      state: 'open',
      review: 'awaiting_you',
      checks: { passed: 1, failed: 0, pending: 0 },
      conflict: false,
      title: 'Sort',
      unresolvedComments: 0,
      unavailableReason: null,
    } as const;
    const unread = run({ status: { state: 'completed' }, stage: 'review', skippedStages: ['review'], pr });
    expect(pipelineTrack(unread).find((item) => item.id === 'agent_review')).toMatchObject({
      state: 'skipped',
      shortLabel: 'No review',
      note: 'No review',
    });
  });

  it('counts on each pipeline gate how often it sent the work back', () => {
    const loop = { to: 'work', reason: '', atMin: 3 } as const;
    const returned = run({
      status: { state: 'running' },
      stage: 'work',
      loops: [
        { from: 'verify', ...loop },
        { from: 'verify', ...loop },
        { from: 'review', ...loop },
      ],
    });
    expect(pipelineTrack(returned).map((item) => item.returns)).toEqual([0, 2, 1, 0]);
  });

  it('does not count a verify loop against CI, which had not run yet', () => {
    const inCi = run({
      status: { state: 'running' },
      stage: 'ci',
      loops: [{ from: 'verify', to: 'work', reason: '', atMin: 9 }],
    });
    expect(stageTrack(inCi)[1]?.attempt).toBe(2);
    expect(stageTrack(inCi)[2]?.attempt).toBe(1);
  });
});

describe('roundSummary', () => {
  const loop = { from: 'verify', to: 'work', reason: 'Two tests failed', atMin: 20 } as const;

  it('counts no round while queued and the first round once started', () => {
    expect(roundSummary(run({ status: { state: 'queued' }, stage: 'work' })).current).toBe(0);
    expect(roundSummary(run({ status: { state: 'running' }, stage: 'work' }))).toMatchObject({ current: 1, max: 7, mark: '' });
  });

  it('marks a round sent back and says why', () => {
    const summary = roundSummary(run({ status: { state: 'running' }, stage: 'work', loops: [loop] }));
    expect(summary).toMatchObject({ current: 2, mark: '↩', tone: 'attention' });
    expect(summary.description).toBe('Round 2 of 7. Round 1 was sent back by Checks: Two tests failed');
  });

  it('marks the last round as passed or failed when the run ends', () => {
    expect(roundSummary(run({ status: { state: 'completed' }, stage: 'review', loops: [loop] })).mark).toBe('✓');
    expect(roundSummary(run({ status: { state: 'failed' }, stage: 'verify' })).mark).toBe('✗');
  });
});

it('the Status column and the current stage cell show the same state, and no stage has started while a plan is made', () => {
  expect(INITIAL_RUNS.some((item) => item.planning)).toBe(true);
  for (const item of INITIAL_RUNS) {
    const track = pipelineTrack(item);
    const cell = track[RUN_STAGES.indexOf(flowStage(item))];
    const cellState = cell?.problem?.tone === 'danger' ? 'failed' : cell?.state;
    expect({ id: item.id, state: cellState }).toEqual({ id: item.id, state: item.planning ? 'not_started' : runSignal(item).state });
  }
});

it('a review whose checks failed is not shown as ready for review', () => {
  const ready = INITIAL_RUNS.find((item) => item.status.state === 'completed' && item.pr?.review === 'awaiting_you');
  if (!ready?.pr) throw new Error('Missing a run that waits for review');
  const blocked = { ...ready, pr: { ...ready.pr, checks: { passed: 3, failed: 1, pending: 0 } } };
  expect(runSignal(blocked)).toEqual({ state: 'failed', label: 'Blocked' });
});
