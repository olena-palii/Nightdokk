import fc from 'fast-check';
import { expect, it } from 'vitest';
import { ticketProjectId } from './tasks';
import { newTicket } from './tickets';
import type { Board } from './types';

const task = newTicket({ id: 'task', key: 'T-1', boardId: 'board', title: 'Task' });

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
