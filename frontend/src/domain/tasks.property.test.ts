import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { PAST_RUNS } from '@/mocks/pastRuns';
import { taskColumn, ticketProjectId, taskRun } from './tasks';
import { boardColumns, stageIds, type Board, type BoardTask, type Run, type RunStatus } from './types';

const [seed] = PAST_RUNS as [Run, ...Run[]];
const task: BoardTask = {
  id: 'task',
  key: 'T-1',
  boardId: 'board',
  storyId: null,
  title: 'Task',
  priority: null,
  waitsFor: [],
  work: { kind: 'human', column: 'ready' },
};

const status = fc.constantFrom<RunStatus>(
  { state: 'queued' },
  { state: 'provisioning' },
  { state: 'running' },
  { state: 'waiting_input', reason: 'question' },
  { state: 'paused_limit', resumeAt: '14:00' },
  { state: 'paused_user' },
  { state: 'completed' },
  { state: 'failed' },
  { state: 'cancelled' },
);
const run = fc
  .record({ status, stage: fc.constantFrom(...stageIds), review: fc.constantFrom('awaiting_you' as const, 'approved' as const, null) })
  .map(({ status: state, stage, review }): Run => ({
    ...seed,
    status: state,
    stage,
    pr: review && {
      number: 1,
      title: 'Change',
      state: 'open',
      checks: { passed: 1, failed: 0, pending: 0 },
      review,
      conflict: false,
      unresolvedComments: 0,
      unavailableReason: null,
    },
  }));

describe('board tasks', () => {
  it('puts a task with a run in doing, review or done, and in review only when someone has to look', () => {
    fc.assert(
      fc.property(run, (linked) => {
        const agentTask: BoardTask = { ...task, work: { kind: 'agent', runId: linked.id } };
        const runsById = new Map([[linked.id, linked]]);
        const column = taskColumn(agentTask, runsById);
        expect(taskRun(agentTask, runsById)).toBe(linked);
        expect(['doing', 'review', 'done']).toContain(column);
        if (linked.status.state === 'cancelled') expect(column).toBe('done');
        if (column === 'review') expect(linked.stage === 'review' || linked.pr?.review === 'awaiting_you').toBe(true);
      }),
    );
  });

  it('keeps a task without a run where it is and refuses a link to a missing run', () => {
    fc.assert(
      fc.property(fc.constantFrom(...boardColumns), fc.uuid(), (column, runId) => {
        const empty = new Map<string, Run>();
        expect(taskColumn({ ...task, work: { kind: 'human', column } }, empty)).toBe(column);
        expect(taskColumn({ ...task, work: { kind: 'to_start' } }, empty)).toBe('ready');
        expect(() => taskColumn({ ...task, work: { kind: 'agent', runId } }, empty)).toThrow(runId);
      }),
    );
  });

  it('finds the project of the board of a ticket, in any order of boards', () => {
    const projects = fc.uniqueArray(fc.uuid(), { minLength: 1, maxLength: 5 });
    fc.assert(
      fc.property(projects, fc.nat(), (ids, pick) => {
        const boards: Board[] = ids.map((id) => ({ id: `board-${id}`, key: 'B', projectId: id, name: 'Board' }));
        const chosen = ids[pick % ids.length] as string;
        const found = ticketProjectId({ ...task, boardId: `board-${chosen}` }, [...boards].reverse());
        expect(found).toBe(chosen);
        expect(() => ticketProjectId({ ...task, boardId: 'missing' }, boards)).toThrow('has no board');
      }),
    );
  });
});
