import fc from 'fast-check';
import { expect, it } from 'vitest';
import { planWaves } from './planWaves';
import type { BoardColumn, BoardTask, Run } from './types';

const STATES: Record<BoardColumn, string> = {
  backlog: 'not_started',
  ready: 'not_started',
  doing: 'working',
  review: 'review_ready',
  done: 'done',
};
const columns = Object.keys(STATES) as BoardColumn[];

it('keeps every ticket of every wave in its place, with the state of its task', () => {
  const tickets = fc.array(fc.record({ column: fc.constantFrom(...columns), known: fc.boolean() }), { maxLength: 4 });
  fc.assert(
    fc.property(fc.array(tickets, { maxLength: 4 }), (waves) => {
      const planned = waves.map((wave, at) => wave.map((item, index) => ({ ...item, ticket: `A${String(at)}-${String(index + 1)}` })));
      const tasks = planned
        .flat()
        .filter(({ known }) => known)
        .map(({ ticket, column }) => ({ key: ticket, work: { kind: 'human', column } }) as BoardTask);
      const shown = planWaves(
        planned.map((wave) => ({ tasks: wave.map(({ ticket }) => ({ ticket })) })),
        tasks,
        new Map(),
      );
      expect(shown.map(({ number }) => number)).toEqual(planned.map((_, index) => index + 1));
      expect(shown.map(({ rows }) => rows.map(({ ticket, state }) => ({ ticket, state })))).toEqual(
        planned.map((wave) => wave.map(({ ticket, column, known }) => ({ ticket, state: known ? STATES[column] : 'not_started' }))),
      );
    }),
  );
});

it('never shows a stopped run as done', () => {
  fc.assert(
    fc.property(fc.constantFrom('cancelled', 'completed'), (state) => {
      const run = { id: 'run-1', stage: 'work', pr: null, status: { state } } as unknown as Run;
      const [wave] = planWaves([{ tasks: [{ ticket: 'A-1', runId: run.id }] }], [], new Map([[run.id, run]]));
      expect(wave?.rows[0]?.state === 'done').toBe(state === 'completed');
    }),
  );
});
