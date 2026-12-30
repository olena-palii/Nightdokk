import fc from 'fast-check';
import { expect, it } from 'vitest';
import { INITIAL_DESIGNS } from '@/mocks/designs';
import { INITIAL_MANAGERS } from '@/mocks/managers';
import type { Design } from './designs';
import { boardIdsOf, restored, withLeader, withoutBoard } from './managerBoards';
import { planOfManager } from './managerPlan';
import type { Manager } from './managers';
import { ticketBook } from './ticketBook';
import { withHistory } from './ticketHistory';
import { newTicket } from './tickets';
import { boardColumns, type Ticket } from './types';

const [seedManager] = INITIAL_MANAGERS as [Manager, ...Manager[]];
const [seedDesign] = INITIAL_DESIGNS as [Design, ...Design[]];
const NAMES = ['First', 'Second'] as const;
const START = NAMES.map((name): Manager => ({ ...seedManager, id: name, name, boards: [] }));
const TICKETS = ['A', 'B', 'C'].map((id) => newTicket({ id, key: id, boardId: 'board', title: id }));
const DESIGN: Design = { ...seedDesign, manager: 'Second', place: { kind: 'ticket', id: 'C' } };

interface World {
  managers: readonly Manager[];
  tickets: readonly Ticket[];
}

const step = fc.record({
  name: fc.constantFrom(...NAMES),
  ticket: fc.constantFrom('A', 'B', 'C'),
  column: fc.constantFrom(...boardColumns),
  action: fc.constantFrom('move' as const, 'move' as const, 'lead' as const, 'leave' as const, 'archive' as const, 'restore' as const),
});

type Step = typeof step extends fc.Arbitrary<infer T> ? T : never;

const managerAfter = (manager: Manager, action: Step['action'], at: string): Manager => {
  if (action === 'leave') return withoutBoard(manager, 'board', at);
  if (action === 'archive') return { ...manager, archivedOn: manager.archivedOn ?? at };
  return action === 'restore' ? restored(manager, at) : manager;
};

function follow({ managers, tickets }: World, { name, ticket, column, action }: Step, at: string): World {
  if (action === 'move') {
    const moved = tickets.map((item) => (item.id === ticket ? { ...item, work: { kind: 'human' as const, column } } : item));
    return { managers, tickets: withHistory({ tickets, runs: [] }, { tickets: moved, runs: [] }, at) };
  }
  if (action === 'lead') {
    const isFree = managers.every((item) => item.archivedOn !== undefined || !boardIdsOf(item).includes('board'));
    const isActive = managers.some((item) => item.name === name && item.archivedOn === undefined);
    return isFree && isActive ? { tickets, managers: withLeader(managers, name, 'board', at) } : { managers, tickets };
  }
  return { tickets, managers: managers.map((item) => (item.name === name ? managerAfter(item, action, at) : item)) };
}

const planOf = (manager: Manager, { tickets }: World) => planOfManager(manager, { designs: [DESIGN], tickets }, ticketBook(tickets, []));

const doneOf = (manager: Manager, world: World) =>
  planOf(manager, world)
    .done.flatMap(({ items }) => items.map(({ ticket, change }) => `${ticket.id} ${change.at}`))
    .sort();

const isWorking = (manager: Manager) => manager.archivedOn === undefined && boardIdsOf(manager).includes('board');

const START_WORLD: World = {
  managers: START,
  tickets: withHistory({ tickets: [], runs: [] }, { tickets: TICKETS, runs: [] }, '2026-12-01 09:00'),
};

const momentOf = (index: number) => `2026-12-${String(2 + Math.floor(index / 5)).padStart(2, '0')} 10:0${String(index % 5)}`;

it('keeps the plan of a manager as it was when the manager stopped, whatever happens later', () => {
  fc.assert(
    fc.property(fc.array(step, { maxLength: 25 }), (steps) => {
      let world = START_WORLD;
      steps.forEach((item, index) => {
        const next = follow(world, item, momentOf(index));
        for (const manager of world.managers.filter(({ archivedOn }) => archivedOn !== undefined)) {
          const later = next.managers.find(({ id }) => id === manager.id) as Manager;
          if (later.archivedOn !== undefined) expect(doneOf(later, next)).toEqual(doneOf(manager, world));
        }
        for (const manager of world.managers.filter((other) => !isWorking(other))) {
          const later = next.managers.find(({ id }) => id === manager.id) as Manager;
          const ofBoard = (list: string[]) => list.filter((entry) => !entry.startsWith('C'));
          if (!isWorking(later)) expect(ofBoard(doneOf(later, next))).toEqual(ofBoard(doneOf(manager, world)));
        }
        world = next;
      });
    }),
    { numRuns: 500 },
  );
});

it('gives each closing of a ticket to one manager at most, and the open tickets only to the one who works now', () => {
  fc.assert(
    fc.property(fc.array(step, { maxLength: 25 }), (steps) => {
      const world = steps.reduce((before, item, index) => follow(before, item, momentOf(index)), START_WORLD);
      const all = world.managers.flatMap((manager) => doneOf(manager, world));
      expect(new Set(all).size).toBe(all.length);
      for (const manager of world.managers) {
        const { inProgress, canStart, next, stuck } = planOf(manager, world);
        const open = [...inProgress, ...canStart, ...next.flat(), ...stuck].filter(({ id }) => id !== 'C');
        if (!isWorking(manager)) expect(open).toEqual([]);
      }
    }),
    { numRuns: 500 },
  );
});

it('lists what the manager closed before the board went to another one, also after the ticket is open again', () => {
  const actions: Step[] = [
    { name: 'First', ticket: 'A', column: 'done', action: 'lead' },
    { name: 'First', ticket: 'A', column: 'done', action: 'move' },
    { name: 'First', ticket: 'A', column: 'done', action: 'archive' },
    { name: 'Second', ticket: 'A', column: 'done', action: 'lead' },
    { name: 'Second', ticket: 'A', column: 'doing', action: 'move' },
    { name: 'Second', ticket: 'B', column: 'done', action: 'move' },
  ];
  const world = actions.reduce((before, item, index) => follow(before, item, momentOf(index)), START_WORLD);
  const [first, second] = world.managers as [Manager, Manager];
  expect(doneOf(first, world)).toEqual([`A ${momentOf(1)}`]);
  expect(doneOf(second, world)).toEqual([`B ${momentOf(5)}`]);
  expect(planOf(second, world).inProgress.map(({ id }) => id)).toEqual(['A']);
});
