import fc from 'fast-check';
import { expect, it } from 'vitest';
import { INITIAL_DESIGNS } from '@/mocks/designs';
import { INITIAL_MANAGERS } from '@/mocks/managers';
import { INITIAL_BOARDS } from '@/mocks/mockData';
import type { Design } from './designs';
import { leadRefusal, managerOfBoard, managerOfTicket, withLeader } from './managerBoards';
import type { Manager } from './managers';
import { newTicket } from './tickets';
import type { Board } from './types';

const [seedManager] = INITIAL_MANAGERS as [Manager, ...Manager[]];
const [seedBoard] = INITIAL_BOARDS as [Board, ...Board[]];
const [seedDesign] = INITIAL_DESIGNS as [Design, ...Design[]];
const manager = (id: string, boardIds: readonly string[] = []): Manager => ({ ...seedManager, id, name: id, projectId: 'a', boardIds });
const board = (id: string, fields: Partial<Board> = {}): Board => ({
  ...seedBoard,
  id,
  key: id,
  projectId: 'a',
  archived: false,
  ...fields,
});
const boards = [board('B1'), board('B2'), board('B3', { projectId: 'b' }), board('B4', { archived: true })] as const;
const START = [manager('First'), manager('Second'), manager('Third')];

const step = fc.record({
  name: fc.constantFrom(...START.map(({ id }) => id)),
  board: fc.constantFrom(...boards),
  action: fc.constantFrom('lead' as const, 'leave' as const, 'archive' as const, 'restore' as const),
});

function follow(
  managers: readonly Manager[],
  { name, board: led, action }: { name: string; board: Board; action: string },
): readonly Manager[] {
  const chosen = managers.find(({ id }) => id === name) as Manager;
  const change = (fields: Partial<Manager>) => managers.map((item) => (item === chosen ? { ...item, ...fields } : item));
  if (action === 'archive') return change({ archivedOn: '2026-12-13' });
  if (action === 'restore') return change({ archivedOn: undefined });
  if (action === 'leave') return change({ boardIds: chosen.boardIds.filter((id) => id !== led.id) });
  return chosen.archivedOn || leadRefusal(managers, chosen, led) ? managers : withLeader(managers, name, led.id);
}

it('gives a board one manager at most, after any order of leading, leaving, archiving and restoring', () => {
  fc.assert(
    fc.property(fc.array(step, { maxLength: 15 }), (steps) => {
      const managers = steps.reduce(follow, START);
      for (const { id } of boards) {
        const holders = managers.filter(({ boardIds }) => boardIds.includes(id));
        expect(holders.length).toBeLessThanOrEqual(1);
        expect(managerOfBoard(managers, id)).toBe(holders.find(({ archivedOn }) => !archivedOn) ?? null);
      }
      expect(managers.flatMap(({ boardIds }) => boardIds).filter((id) => id === 'B3' || id === 'B4')).toEqual([]);
    }),
    { numRuns: 1000 },
  );
});

it('says why a manager cannot lead a board', () => {
  const managers = [manager('First', ['B1']), manager('Second')] as const;
  const refusals = boards.map((item) => leadRefusal(managers, managers[1], item));
  expect(refusals).toEqual(['B1 already has the manager First.', null, 'B3 is in another project than Second.', 'B4 is in the archive.']);
});

it('gives a ticket to the manager of its design, and to the manager of its board only without a design', () => {
  const ticket = newTicket({ id: '1', key: 'T-1', boardId: 'B1', title: 'Ticket' });
  const managers = [manager('First', ['B1']), manager('Second')];
  const design = (name: string | null): Design => ({ ...seedDesign, manager: name, place: { kind: 'ticket', id: '1' } });
  const ofTicket = (...designs: Design[]) => managerOfTicket(ticket, { managers, designs, tickets: [ticket] })?.id ?? null;
  expect([ofTicket(), ofTicket(design('Second')), ofTicket(design(null))]).toEqual(['First', 'Second', null]);
});
