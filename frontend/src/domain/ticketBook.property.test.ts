import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { PAST_RUNS } from '@/mocks/pastRuns';
import { taskRun } from './tasks';
import { ticketBook, withStatusFromParts } from './ticketBook';
import { boardColumns, stageIds, type BoardColumn, type BoardTask, type Run, type RunStatus } from './types';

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

function expectedFromParts(inside: readonly BoardColumn[], closed: boolean, nested: boolean): BoardColumn {
  const started = inside.some((column) => column !== 'backlog' && column !== 'ready');
  if (!inside.every((column) => column === 'done')) return started ? 'doing' : inside.includes('ready') ? 'ready' : 'backlog';
  if (closed) return 'done';
  return nested ? 'doing' : 'review';
}

describe('the status of a ticket', () => {
  it('puts a task in done only when its run succeeded and its pull request is merged, and back when the run stopped', () => {
    fc.assert(
      fc.property(run, (linked) => {
        const agentTask: BoardTask = { ...task, work: { kind: 'agent', runId: linked.id } };
        const runsById = new Map([[linked.id, linked]]);
        const column = ticketBook([agentTask], [linked]).columnOf(agentTask);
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
        const columnOf = (work: BoardTask['work']) => ticketBook([], []).columnOf({ ...task, work });
        expect(columnOf({ kind: 'human', column })).toBe(column === 'backlog' ? 'ready' : column);
        expect(columnOf({ kind: 'to_start' })).toBe('ready');
        expect(() => columnOf({ kind: 'agent', runId })).toThrow(runId);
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
        const { columnOf } = ticketBook([waiting, ...others], []);
        expect(columnOf(waiting)).toBe(columns.every((column) => column === 'done') ? 'ready' : 'backlog');
        const started: BoardTask = { ...waiting, work: { kind: 'human', column: 'doing' } };
        expect(columnOf(started)).toBe('doing');
      }),
    );
  });

  it('puts a task whose agent already plans in doing, also when it waits for another task', () => {
    fc.assert(
      fc.property(fc.constantFrom(...boardColumns), (column) => {
        const other: BoardTask = { ...task, id: 'other', work: { kind: 'human', column } };
        const planned: BoardTask = { ...task, work: { kind: 'agent', runId: seed.id }, waitsFor: ['other'] };
        const planning: Run = { ...seed, status: { state: 'running' }, planning: { state: 'thinking', answers: [] } };
        expect(ticketBook([planned, other], [planning]).columnOf(planned)).toBe('doing');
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
          const { columnOf, moveRefusal } = ticketBook([moved, other], []);
          const now = columnOf(moved);
          const refusal = moveRefusal(moved, to);
          if (now === to) expect(refusal).toBeNull();
          else if (now === 'backlog') expect(refusal).toBe('T-1 waits for T-2.');
          else {
            const after = columnOf({ ...moved, work: { kind: 'human', column: to } });
            expect(refusal === null).toBe(after === to);
          }
          const agents: BoardTask = { ...moved, work: { kind: 'to_start' } };
          expect(moveRefusal(agents, to)).toContain('assigned to an agent');
        },
      ),
    );
  });

  it('gives a ticket with parts the status of its parts, at every level', () => {
    const columns = fc.array(fc.constantFrom(...boardColumns), { minLength: 1, maxLength: 4 });
    fc.assert(
      fc.property(columns, fc.boolean(), fc.boolean(), (inside, closed, nested) => {
        const top: BoardTask = { ...task, id: 'top', type: 'story', work: { kind: 'human', column: closed ? 'done' : 'backlog' } };
        const middle: BoardTask = { ...top, id: 'middle', parentId: 'top' };
        const parent = nested ? middle : top;
        const blocker: BoardTask = { ...task, id: 'blocker' };
        const parts = inside.map((column, index): BoardTask => ({
          ...task,
          id: `part-${String(index)}`,
          parentId: parent.id,
          waitsFor: column === 'backlog' ? ['blocker'] : [],
          work: { kind: 'human', column },
        }));
        const all = [top, ...(nested ? [middle] : []), ...parts, blocker];
        const expected = expectedFromParts(inside, closed, nested);
        expect(ticketBook(all, []).columnOf(top)).toBe(expected);
        const saved = withStatusFromParts(all, []);
        const afterSave = saved[0] as BoardTask;
        expect(ticketBook(saved, []).columnOf(afterSave)).toBe(expected);
        expect(afterSave.work).toEqual({ kind: 'human', column: expected === 'done' ? 'done' : 'backlog' });
      }),
    );
  });

  it('makes a part wait for what its parents wait for, and names the unfinished work before it', () => {
    const at = (id: string, fields: Partial<BoardTask>): BoardTask => ({ ...task, id, key: id, ...fields });
    const book = (blockerDone: boolean) =>
      ticketBook(
        [
          at('before', { type: 'story' }),
          at('step', { parentId: 'before', work: { kind: 'human', column: blockerDone ? 'done' : 'doing' } }),
          at('top', { type: 'story', waitsFor: ['before'] }),
          at('middle', { parentId: 'top' }),
          at('part', { parentId: 'middle' }),
        ],
        [],
      );
    const part = at('part', { parentId: 'middle' });
    const before = (blockerDone: boolean) => {
      const { columnOf, blockersOf, workBefore, moveRefusal } = book(blockerDone);
      return [columnOf(part), blockersOf(part).map(({ id }) => id), workBefore(part).map(({ id }) => id), moveRefusal(part, 'doing')];
    };
    expect(before(false)).toEqual(['backlog', ['before'], ['step'], 'part waits for before.']);
    expect(before(true)).toEqual(['backlog', ['before'], ['before'], 'part waits for before.']);
  });

  it('closes a ticket with parts only by hand and only when they are all done', () => {
    const story: BoardTask = { ...task, id: 'story', key: 'T-9', type: 'story', work: { kind: 'human', column: 'backlog' } };
    const part = (column: BoardColumn): BoardTask => ({ ...task, parentId: 'story', work: { kind: 'human', column } });
    const refusals = (parent: BoardTask, column: BoardColumn) =>
      boardColumns.filter((to) => ticketBook([parent, part(column)], []).moveRefusal(parent, to) !== null);
    expect(refusals(story, 'done')).toEqual(['backlog', 'ready', 'doing']);
    expect(refusals({ ...story, work: { kind: 'human', column: 'done' } }, 'done')).toEqual(['backlog', 'ready', 'doing']);
    expect(refusals(story, 'doing')).toEqual(['backlog', 'ready', 'review', 'done']);
  });
});
