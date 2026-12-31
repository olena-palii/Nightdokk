import fc from 'fast-check';
import { expect, it } from 'vitest';
import { INITIAL_DESIGNS } from '@/mocks/designs';
import { INITIAL_MANAGERS } from '@/mocks/managers';
import { INITIAL_BOARDS } from '@/mocks/mockData';
import type { Design } from './designs';
import { boardIdsOf, leadRefusal, managerOfBoard, managerOfTicket, pastLeads, restored, withLeader, withoutBoard } from './managerBoards';
import type { BoardLead, Manager } from './managers';
import { newTicket } from './tickets';
import { dayBefore } from './today';
import type { Board } from './types';

const [seedManager] = INITIAL_MANAGERS as [Manager, ...Manager[]];
const [seedBoard] = INITIAL_BOARDS as [Board, ...Board[]];
const [seedDesign] = INITIAL_DESIGNS as [Design, ...Design[]];
const manager = (id: string, boardIds: readonly string[] = []): Manager => ({
  ...seedManager,
  id,
  name: id,
  projectId: 'a',
  boards: boardIds.map((boardId) => ({ boardId, from: '2026-12-01', to: null })),
});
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

type Step = { name: string; board: Board; action: string };

function follow(managers: readonly Manager[], { name, board: led, action }: Step, today: string): readonly Manager[] {
  const chosen = managers.find(({ id }) => id === name) as Manager;
  const change = (changed: Manager) => managers.map((item) => (item === chosen ? changed : item));
  if (action === 'archive') return change({ ...chosen, archivedOn: chosen.archivedOn ?? today });
  if (action === 'restore') return change(restored(chosen, today));
  if (chosen.archivedOn) return managers;
  if (action === 'leave') return change(withoutBoard(chosen, led.id, today));
  return leadRefusal(managers, chosen, led) ? managers : withLeader(managers, name, led.id, today);
}

const has = (list: readonly BoardLead[], { boardId, from, to }: BoardLead) =>
  list.some((lead) => lead.boardId === boardId && lead.from === from && (to === null || lead.to === to));

it('gives a board one manager at a time, and never forgets who led it and when', () => {
  fc.assert(
    fc.property(fc.array(step, { maxLength: 15 }), (steps) => {
      let managers: readonly Manager[] = START;
      steps.forEach((item, index) => {
        const next = follow(managers, item, dayBefore(steps.length - Math.floor(index / 2)));
        for (const { id, boards: led } of managers) {
          const kept = next.find((other) => other.id === id)?.boards ?? [];
          expect(led.every((lead) => has(kept, lead))).toBe(true);
        }
        managers = next;
        for (const { id } of boards) {
          const holders = managers.filter((other) => boardIdsOf(other).includes(id));
          expect(holders.length).toBeLessThanOrEqual(1);
          expect(managerOfBoard(managers, id)).toBe(holders.find(({ archivedOn }) => !archivedOn) ?? null);
          const past = pastLeads(managers).filter(({ boardId }) => boardId === id);
          expect(past.every(({ from, to }) => from <= to)).toBe(true);
          expect(past.every((lead, place) => place === 0 || lead.to <= (past[place - 1]?.from ?? ''))).toBe(true);
        }
      });
      expect(managers.flatMap(boardIdsOf).filter((id) => id === 'B3' || id === 'B4')).toEqual([]);
    }),
    { numRuns: 1000 },
  );
});

it('ends the time of an archived manager on the day of the archive, and starts a new one when it comes back', () => {
  const archived: Manager = { ...manager('First', ['B1']), archivedOn: '2026-12-05' };
  const [taken] = withLeader([archived, manager('Second')], 'Second', 'B1', '2026-12-09');
  expect(taken?.boards).toEqual([{ boardId: 'B1', from: '2026-12-01', to: '2026-12-05' }]);
  expect(restored(archived, '2026-12-09').boards).toEqual([
    { boardId: 'B1', from: '2026-12-01', to: '2026-12-05' },
    { boardId: 'B1', from: '2026-12-09', to: null },
  ]);
});

it('says why a manager cannot lead a board', () => {
  const managers = [manager('First', ['B1']), manager('Second')] as const;
  const refusals = boards.map((item) => leadRefusal(managers, managers[1], item));
  expect(refusals).toEqual(['B1 already has the manager First.', null, 'B3 is in another project than Second.', 'B4 is in the archive.']);
});

it('gives a ticket to the manager of its design, and to the manager of its board only without a design', () => {
  const ticket = newTicket({ id: '1', key: 'T-1', boardId: 'B1', title: 'Ticket' });
  const managers = [manager('First', ['B1']), manager('Second')];
  const design = (name: string | null): Design => ({
    ...seedDesign,
    managers: name === null ? [] : [{ manager: name, from: '2026-12-01', to: null }],
    place: { kind: 'ticket', id: '1' },
  });
  const ofTicket = (...designs: Design[]) => managerOfTicket(ticket, { managers, designs, tickets: [ticket] })?.id ?? null;
  expect([ofTicket(), ofTicket(design('Second')), ofTicket(design(null))]).toEqual(['First', 'Second', null]);
});
