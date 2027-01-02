import { describe, expect, it } from 'vitest';
import { createRun } from '@/mocks/createRun';
import { messageFate, type MessageFate } from './runMessages';
import type { Run } from './types';

const run = (status: Run['status'], fields: Partial<Run> = {}) =>
  createRun({
    id: 'run-1',
    projectId: 'nightdokk',
    title: 'Task',
    model: 'claude-sonnet',
    effort: 'medium',
    status,
    stage: 'work',
    now: 'Now',
    branch: 'feat/task',
    ...fields,
  });

const pr = (state: 'open' | 'merged' | 'closed', review: 'none' | 'awaiting_you' = 'none') =>
  ({ number: 1, state, review }) as NonNullable<Run['pr']>;

const CASES: readonly [string, Run, MessageFate][] = [
  ['waits in the queue', run({ state: 'queued' }), 'waits'],
  ['works', run({ state: 'running' }), 'waits'],
  ['asks something', run({ state: 'waiting_input', reason: 'question' }, { question: 'Which one?' }), 'answers'],
  ['waits for its checks', run({ state: 'completed' }, { pr: pr('open') }), 'waits'],
  ['waits for approval', run({ state: 'completed' }, { pr: pr('open', 'awaiting_you') }), 'before_approval'],
  ['is paused', run({ state: 'paused_user' }), 'waits'],
  ['is at a limit', run({ state: 'paused_limit', resumeAt: '03:18' }), 'waits'],
  ['has failed', run({ state: 'failed' }), 'waits'],
  ['is merged', run({ state: 'completed' }, { pr: pr('merged') }), 'closed'],
  ['is cancelled', run({ state: 'cancelled' }), 'closed'],
  ['is archived', run({ state: 'running' }, { archived: true }), 'closed'],
];

describe('a message to a run', () => {
  it.each(CASES)('when the run %s', (_, found, fate) => {
    expect(messageFate(found)).toBe(fate);
  });
});
