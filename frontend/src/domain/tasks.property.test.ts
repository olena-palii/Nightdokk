import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { PAST_RUNS } from '@/mocks/pastRuns';
import { boardColumn, moveRefusal, taskColumn, ticketProjectId, taskRun } from './tasks';
import { boardColumns, stageIds, type Board, type BoardTask, type Run, type RunStatus } from './types';

const [seed] = PAST_RUNS as [Run, ...Run[]];
const task: BoardTask = {
  id: 'task',
  key: 'T-1',
  boardId: 'board',
  parentId: null,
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
  .record({
    status,
    stage: fc.constantFrom(...stageIds),
    prState: fc.constantFrom('open' as const, 'merged' as const, 'closed' as const),
    review: fc.constantFrom('awaiting_you' as const, 'approved' as const, null),
  })
  .map(({ status: state, stage, review, prState }): Run => ({
    ...seed,
    status: state,
    stage,
    pr: review && {
      number: 1,
      title: 'Change',
      state: prState,
      checks: { passed: 1, failed: 0, pending: 0 },
      review,
      conflict: false,
      unresolvedComments: 0,
      unavailableReason: null,
    },
  }));

describe('board tasks', () => {
  it('puts a task in done only when its run succeeded and its pull request is merged, and back when the run stopped', () => {
    fc.assert(
      fc.property(run, (linked) => {
        const agentTask: BoardTask = { ...task, work: { kind: 'agent', runId: linked.id } };
        const runsById = new Map([[linked.id, linked]]);
        const column = taskColumn(agentTask, runsById);
        expect(taskRun(agentTask, runsById)).toBe(linked);
        const { state } = linked.status;
        const merged = linked.pr?.state === 'merged';
        expect(column === 'done').toBe(state === 'completed' && merged);
        expect(column === 'ready').toBe(state === 'cancelled' || state === 'failed');
        if (column === 'review') expect(linked.stage === 'review' || state === 'completed').toBe(true);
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

  it('puts a task that nobody has started in ready only when every task it waits for is done', () => {
    const notStarted = fc.constantFrom<BoardTask['work']>(
      { kind: 'human', column: 'backlog' },
      { kind: 'human', column: 'ready' },
      { kind: 'to_start' },
    );
    fc.assert(
      fc.property(notStarted, fc.array(fc.constantFrom(...boardColumns), { maxLength: 4 }), (work, columns) => {
        const others = columns.map((column, index): BoardTask => ({
          ...task,
          id: `other-${String(index)}`,
          work: { kind: 'human', column },
        }));
        const waiting: BoardTask = { ...task, work, waitsFor: others.map(({ id }) => id) };
        const byId = new Map([waiting, ...others].map((item) => [item.id, item]));
        expect(boardColumn(waiting, byId, new Map())).toBe(columns.every((column) => column === 'done') ? 'ready' : 'backlog');
        const started: BoardTask = { ...waiting, work: { kind: 'human', column: 'doing' } };
        expect(boardColumn(started, byId, new Map())).toBe('doing');
      }),
    );
  });

  it('puts a task whose agent already plans in doing, also when it waits for another task', () => {
    fc.assert(
      fc.property(fc.constantFrom(...boardColumns), (column) => {
        const other: BoardTask = { ...task, id: 'other', work: { kind: 'human', column } };
        const planned: BoardTask = { ...task, work: { kind: 'agent', runId: seed.id }, waitsFor: ['other'] };
        const planning: Run = { ...seed, status: { state: 'running' }, planning: { state: 'thinking', answers: [] } };
        const byId = new Map([planned, other].map((item) => [item.id, item]));
        expect(boardColumn(planned, byId, new Map([[seed.id, planning]]))).toBe('doing');
      }),
    );
  });

  it('moves a waiting task nowhere, and a task between Waiting and Ready never by hand', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...boardColumns),
        fc.constantFrom(...boardColumns),
        fc.constantFrom(...boardColumns),
        (from, to, blocker) => {
          const other: BoardTask = { ...task, id: 'other', key: 'T-2', work: { kind: 'human', column: blocker } };
          const moved: BoardTask = { ...task, work: { kind: 'human', column: from }, waitsFor: ['other'] };
          const byId = new Map([moved, other].map((item) => [item.id, item]));
          const now = boardColumn(moved, byId, new Map());
          const refusal = moveRefusal(moved, to, byId, new Map());
          if (now === to) expect(refusal).toBeNull();
          else if (now === 'backlog') expect(refusal).toBe('T-1 waits for T-2.');
          else {
            const after = boardColumn({ ...moved, work: { kind: 'human', column: to } }, byId, new Map());
            expect(refusal === null).toBe(after === to);
          }
          const agents: BoardTask = { ...moved, work: { kind: 'to_start' } };
          expect(moveRefusal(agents, to, byId, new Map())).toContain('assigned to an agent');
        },
      ),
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
