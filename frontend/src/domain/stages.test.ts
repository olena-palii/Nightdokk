import { describe, expect, it } from 'vitest';
import { createRun } from '@/mocks/createRun';
import { INITIAL_RUNS } from '@/mocks/mockData';
import { RUN_STAGES } from './orchestratorRuns';
import { flowStage, roundSummary, pipelineTrack, runSignal, stageTrack, stageActivity } from './stages';
import type { Run } from './types';

function run(seed: Pick<Run, 'status' | 'stage'> & Partial<Run>): Run {
  return createRun({
    id: 'run-1',
    projectId: 'nightdokk',
    title: 'Example',
    model: 'claude-sonnet-5-5',
    effort: 'medium',
    branch: 'fix/example',
    now: '',
    ...seed,
  });
}

const states = (value: Run) => stageTrack(value).map((item) => item.state);

describe('stageTrack', () => {
  it('shows every stage empty while queued, even when one will be skipped', () =>
    expect(new Set(states(run({ status: { state: 'queued' }, stage: 'implement', skippedStages: ['reproduce'] })))).toEqual(
      new Set(['not_started']),
    ));

  it('empties later stages and counts attempts after verify sends the run back', () => {
    const sentBack = run({
      status: { state: 'running' },
      stage: 'implement',
      loops: [
        { from: 'verify', to: 'implement', reason: '', atMin: 3 },
        { from: 'verify', to: 'implement', reason: '', atMin: 6 },
      ],
    });
    expect(states(sentBack)).toEqual(['done', 'working', 'not_started', 'not_started', 'not_started', 'not_started']);
    expect(stageTrack(sentBack).map((item) => item.attempt)).toEqual([1, 3, 1, 1, 1, 1]);
    expect(pipelineTrack(sentBack).map((item) => item.state)).toEqual(['working', 'not_started', 'not_started', 'not_started']);
  });

  it('counts on each pipeline gate how often it sent the work back', () => {
    const loop = { to: 'implement', reason: '', atMin: 3 } as const;
    const returned = run({
      status: { state: 'running' },
      stage: 'implement',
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
      loops: [{ from: 'verify', to: 'implement', reason: '', atMin: 9 }],
    });
    expect(stageTrack(inCi)[3]?.attempt).toBe(2);
    expect(stageTrack(inCi)[4]?.attempt).toBe(1);
  });
});

describe('roundSummary', () => {
  const loop = { from: 'verify', to: 'implement', reason: 'Two tests failed', atMin: 20 } as const;

  it('counts no round while queued and the first round once started', () => {
    expect(roundSummary(run({ status: { state: 'queued' }, stage: 'implement' })).current).toBe(0);
    expect(roundSummary(run({ status: { state: 'running' }, stage: 'implement' }))).toMatchObject({ current: 1, max: 7, mark: '' });
  });

  it('marks a round sent back and says why', () => {
    const summary = roundSummary(run({ status: { state: 'running' }, stage: 'implement', loops: [loop] }));
    expect(summary).toMatchObject({ current: 2, mark: '↩', tone: 'attention' });
    expect(summary.description).toBe('Round 2 of 7. Round 1 was sent back by Checks: Two tests failed');
  });

  it('marks the last round as passed or failed when the run ends', () => {
    expect(roundSummary(run({ status: { state: 'completed' }, stage: 'review', loops: [loop] })).mark).toBe('✓');
    expect(roundSummary(run({ status: { state: 'failed' }, stage: 'verify' })).mark).toBe('✗');
  });
});

it('separates active work from waiting runs and excludes history and other gates', () => {
  const runs = [
    run({ stage: 'implement', status: { state: 'running' } }),
    run({ stage: 'refactor', status: { state: 'running' } }),
    run({ stage: 'implement', status: { state: 'waiting_input', reason: 'blocked' } }),
    run({ stage: 'verify', status: { state: 'running' } }),
    run({ stage: 'implement', status: { state: 'completed' } }),
  ];
  expect(stageActivity(runs, 'work')).toEqual([
    { state: 'working', label: 'Working', count: 2 },
    { state: 'needs_you', label: 'Needs you', count: 1 },
  ]);
});

it('the Status column and the current stage cell show the same state for every prototype run', () => {
  for (const item of INITIAL_RUNS) {
    const track = pipelineTrack(item);
    const cell = track[RUN_STAGES.indexOf(flowStage(item))];
    const cellState = cell?.problem?.tone === 'danger' ? 'failed' : cell?.state;
    expect({ id: item.id, state: runSignal(item).state }).toEqual({ id: item.id, state: cellState });
  }
});

it('a review blocked by a merge conflict is not shown as ready for review', () => {
  const blocked = INITIAL_RUNS.find((item) => item.status.state === 'completed' && item.pr?.review === 'awaiting_you' && item.pr.conflict);
  expect(blocked && runSignal(blocked)).toEqual({ state: 'failed', label: 'Blocked' });
});
