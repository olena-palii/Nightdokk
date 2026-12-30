import { describe, expect, it } from 'vitest';
import { createRun } from '@/mocks/createRun';
import { withAgentSessions } from '@/mocks/agentSessions';
import { INITIAL_RUNS } from '@/mocks/mockData';
import { agentSessionRuns, isRunOver, sessionOfStep } from './agentSessions';
import { needsAttention, runStatus } from './format';
import { ownerMove } from './ownerMove';
import { lastSessionNumber } from './sessionIds';
import { canArchive, canWrite, sessionKind, sessionTab } from './sessions';
import type { Run, RunStep } from './types';

const step = (id: string, agent: string, state: RunStep['state']): RunStep => ({
  id,
  stage: id === 's2' ? 'review' : 'implement',
  label: `Step ${id}`,
  model: 'claude-sonnet',
  modelVersion: null,
  effort: 'medium',
  agent,
  state,
  attempts: 1,
  minutes: 2,
  tokens: 100,
  costUsd: 0.1,
});

function run(status: Run['status'], steps: RunStep[], over: Partial<Run> = {}): Run {
  const seed = createRun({
    id: 'run-900',
    projectId: 'nightdokk',
    title: 'Task',
    model: 'claude-sonnet',
    effort: 'medium',
    status,
    stage: 'implement',
    now: 'Now',
    branch: 'run/run-900',
    steps,
    ...over,
  });
  const [built] = withAgentSessions([seed]);
  if (!built) throw new Error('No run');
  return built;
}

const statesOf = (parent: Run) => agentSessionRuns([parent]).map((session) => session.status.state);

describe('sessions of a run’s agents', () => {
  it('gives an agent called again the same session, and each agent its own', () => {
    const parent = run({ state: 'running' }, [
      step('s1', 'coder', 'done'),
      step('s2', 'reviewer', 'done'),
      step('s3', 'coder', 'running'),
      step('s4', 'tester', 'pending'),
    ]);
    expect(agentSessionRuns([parent]).map((session) => session.agentOf?.role)).toEqual(['Coordinator', 'Implement', 'Review']);
    expect(sessionOfStep(parent, 's1')).toBe(sessionOfStep(parent, 's3'));
    expect(sessionOfStep(parent, 's2')).not.toBe(sessionOfStep(parent, 's1'));
    expect(sessionOfStep(parent, 's4')).toBeUndefined();
  });

  it('numbers every mock session once', () => {
    const ids = [...INITIAL_RUNS, ...agentSessionRuns(INITIAL_RUNS)].map(({ id }) => id).filter((id) => id.startsWith('session-'));
    expect(ids.length).toBeGreaterThan(20);
    expect(new Set(ids).size).toBe(ids.length);
    expect(lastSessionNumber(['session-9', 'run-500', 'session-12'])).toBe(12);
  });

  it('follows the state of its steps and of the run', () => {
    const steps = [step('s1', 'coder', 'running'), step('s2', 'reviewer', 'done')];
    expect(statesOf(run({ state: 'running' }, steps))).toEqual(['running', 'running', 'completed']);
    expect(statesOf(run({ state: 'paused_user' }, steps))).toEqual(['paused_user', 'paused_user', 'completed']);
    const asked = run({ state: 'waiting_input', reason: 'question' }, [step('s1', 'coder', 'waiting')]);
    expect(statesOf(asked)).toEqual(['waiting_input', 'paused_user']);
    expect(statesOf(run({ state: 'failed' }, [step('s1', 'coder', 'failed')]))).toEqual(['failed', 'failed']);
  });

  it('is archived when the run is Done or Cancelled, and never takes a message', () => {
    const steps = [step('s1', 'coder', 'done')];
    const review = { number: 1, state: 'open', review: 'awaiting_you' } as NonNullable<Run['pr']>;
    const open = [run({ state: 'completed' }, steps, { pr: review }), run({ state: 'failed' }, steps, { worktreeRemoved: true })];
    const over = [run({ state: 'completed' }, steps), run({ state: 'cancelled' }, steps)];
    expect(open.map(isRunOver)).toEqual([false, false]);
    expect(over.map(isRunOver)).toEqual([true, true]);
    expect(open.flatMap((parent) => agentSessionRuns([parent]).map(sessionTab))).toEqual(['active', 'active', 'active', 'active']);
    expect(over.flatMap((parent) => agentSessionRuns([parent]).map(sessionTab))).toEqual(['archived', 'archived', 'archived', 'archived']);
    for (const session of agentSessionRuns(open)) {
      expect(sessionKind(session)).toBe('orchestrator');
      expect([canWrite(session), canArchive(session)]).toEqual([false, false]);
    }
  });
});

describe('a session you talk to directly', () => {
  const direct = (status: Run['status'], archived?: true) =>
    run(status, [], { id: 'session-9', kind: 'job', ...(archived && { archived }) });
  const states: Run['status'][] = [
    { state: 'running' },
    { state: 'waiting_input', reason: 'question' },
    { state: 'paused_user' },
    { state: 'completed' },
    { state: 'failed' },
    { state: 'cancelled' },
  ];

  it('takes a message and can be archived in any state until it is archived', () => {
    for (const status of states) {
      expect([canWrite(direct(status)), canArchive(direct(status))], status.state).toEqual([true, true]);
      expect([canWrite(direct(status, true)), canArchive(direct(status, true))], status.state).toEqual([false, false]);
    }
  });

  it('keeps its last state once archived, and asks nothing of you', () => {
    const asked: Run['status'] = { state: 'waiting_input', reason: 'question' };
    expect(runStatus(direct(asked, true)).label).toBe(runStatus(direct(asked)).label);
    expect([needsAttention(direct(asked)), needsAttention(direct(asked, true))]).toEqual([true, false]);
    expect(ownerMove(direct(asked, true))).toBeNull();
    expect(runStatus(direct({ state: 'paused_limit', resumeAt: '09:00' }, true)).label).toBe('Paused');
  });
});
