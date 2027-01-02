import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { createRun } from '@/mocks/createRun';
import { messageFate, takesMessages } from './runMessages';
import type { Run } from './types';

const STATES = ['queued', 'provisioning', 'running', 'waiting_input', 'paused_limit', 'paused_user', 'completed', 'failed', 'cancelled'];

const anyRun = fc
  .record({
    kind: fc.constantFrom<Run['kind']>('orchestrator', 'job'),
    state: fc.constantFrom(...STATES),
    question: fc.constantFrom(null, 'Which one?'),
    archived: fc.boolean(),
    pr: fc.option(
      fc.record({
        state: fc.constantFrom('draft', 'open', 'merged', 'closed'),
        review: fc.constantFrom('none', 'awaiting_you', 'approved'),
      }),
    ),
  })
  .map(({ kind, state, question, archived, pr }) =>
    createRun({
      id: 'run-1',
      projectId: 'nightdokk',
      title: 'Task',
      model: 'claude-sonnet',
      effort: 'medium',
      status: { state } as Run['status'],
      stage: 'work',
      now: 'Now',
      branch: 'feat/task',
      kind,
      question,
      archived: archived || undefined,
      pr: pr as Run['pr'],
    }),
  );

describe('what a message to a run does', () => {
  it('fits the state of any run', () => {
    fc.assert(
      fc.property(anyRun, (run) => {
        const fate = messageFate(run);
        expect(takesMessages(run)).toBe(fate !== 'closed');
        if (run.archived) expect(fate).toBe('closed');
        else expect(fate === 'answers').toBe(run.status.state === 'waiting_input' && run.question !== null);
        if (fate === 'before_approval') {
          expect([run.status.state, run.pr?.review]).toEqual(['completed', 'awaiting_you']);
          expect(['draft', 'open']).toContain(run.pr?.state);
        }
        if (fate === 'at_once') expect(run.kind).toBe('job');
        if (run.kind === 'orchestrator' && run.status.state === 'cancelled') expect(fate).toBe('closed');
      }),
    );
  });
});
