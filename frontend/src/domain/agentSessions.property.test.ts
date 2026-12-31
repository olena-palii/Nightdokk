import fc from 'fast-check';
import { expect, it } from 'vitest';
import { createRun } from '@/mocks/createRun';
import { agentSessionRuns, isRunOver, sessionOfStep } from './agentSessions';
import { canArchive, canWrite } from './sessions';
import type { AgentSession, Run, RunStep } from './types';

const agents = ['coder', 'reviewer', 'tester'] as const;

const steps = fc
  .array(
    fc.record({
      agent: fc.constantFrom(...agents),
      state: fc.constantFrom<RunStep['state']>('done', 'running', 'waiting', 'failed', 'cancelled'),
    }),
    { minLength: 1, maxLength: 6 },
  )
  .map((list) =>
    list.map<RunStep>(({ agent, state }, index) => ({
      id: `s${String(index)}`,
      label: 'Step',
      model: 'claude-sonnet',
      modelVersion: null,
      effort: 'medium',
      agent,
      state,
      attempts: 1,
      minutes: 1,
      tokens: 1,
      costUsd: null,
    })),
  );

const runs: fc.Arbitrary<Run> = fc
  .record({
    steps,
    state: fc.constantFrom('running' as const, 'paused_user' as const, 'completed' as const, 'failed' as const, 'cancelled' as const),
    worktreeRemoved: fc.boolean(),
  })
  .map(({ steps: made, state, worktreeRemoved }) => {
    const sessions: AgentSession[] = agents.map((agent, index) => ({
      id: `session-${String(index + 1)}`,
      agent,
      role: agent,
      task: 'Task',
      stepIds: made.filter((step) => step.agent === agent).map((step) => step.id),
      stream: [],
    }));
    return createRun({
      id: 'run-900',
      projectId: 'nightdokk',
      title: 'Task',
      model: 'claude-sonnet',
      effort: 'medium',
      status: { state },
      stage: 'implement',
      now: 'Now',
      branch: 'run/run-900',
      steps: made,
      worktreeRemoved,
      agentSessions: sessions,
    });
  });

it('never takes a message or an Archive for an agent of a run, and is archived exactly when the run is over', () => {
  fc.assert(
    fc.property(runs, (run) => {
      for (const session of agentSessionRuns([run])) {
        expect([canWrite(session), canArchive(session)]).toEqual([false, false]);
        expect(session.archived === true).toBe(isRunOver(run));
        expect(session.agentOf?.runId).toBe(run.id);
      }
    }),
  );
});

it('counts every step in the one session that did it', () => {
  fc.assert(
    fc.property(runs, (run) => {
      const sessions = agentSessionRuns([run]);
      for (const step of run.steps) {
        const owners = sessions.filter((session) => session.steps.some(({ id }) => id === step.id));
        expect(owners.map(({ id }) => id)).toEqual([sessionOfStep(run, step.id)]);
      }
    }),
  );
});
