import fc from 'fast-check';
import { expect, it } from 'vitest';
import { INITIAL_DESIGNS } from '@/mocks/designs';
import { INITIAL_MANAGERS } from '@/mocks/managers';
import { managerOf, type Design } from './designs';
import { boardIdsOf, restored, withLeader, withoutBoard } from './managerBoards';
import { afterArchive, afterRestore, withManager } from './managerDesigns';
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
const DESIGN: Design = { ...seedDesign, status: 'in_progress', managers: [], place: { kind: 'ticket', id: 'C' } };

interface World {
  design: Design;
  managers: readonly Manager[];
  tickets: readonly Ticket[];
}

const step = fc.record({
  name: fc.constantFrom(...NAMES),
  target: fc.constantFrom('board' as const, 'design' as const),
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

function designAfter({ design, managers }: World, { name, target, action }: Step, at: string): Design {
  const manager = managers.find((item) => item.name === name) as Manager;
  const [changed] =
    action === 'archive' ? afterArchive([design], name, at) : action === 'restore' ? afterRestore([design], manager, at) : [design];
  if (target === 'board') return changed ?? design;
  if (action === 'lead' && manager.archivedOn === undefined) return withManager(design, name, at);
  return action === 'leave' && managerOf(design) === name ? withManager(design, null, at) : (changed ?? design);
}

function follow(world: World, item: Step, at: string): World {
  return { ...boardAfter(world, item, at), design: designAfter(world, item, at) };
}

function boardAfter({ managers, tickets }: World, { name, target, ticket, column, action }: Step, at: string): Omit<World, 'design'> {
  if (target === 'design' && (action === 'lead' || action === 'leave')) return { managers, tickets };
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

const planOf = (manager: Manager, { design, tickets }: World) =>
  planOfManager(manager, { designs: [design], tickets }, ticketBook(tickets, []));

const doneOf = (manager: Manager, world: World) =>
  planOf(manager, world)
    .done.flatMap(({ items }) => items.map(({ ticket, change }) => `${ticket.id} ${change.at}`))
    .sort();

const isLeading = (manager: Manager, { design }: World, ticketId: string) =>
  manager.archivedOn === undefined && (ticketId === 'C' ? managerOf(design) === manager.name : boardIdsOf(manager).includes('board'));

const START_WORLD: World = {
  design: DESIGN,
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
        for (const manager of world.managers) {
          const later = next.managers.find(({ id }) => id === manager.id) as Manager;
          for (const ticketId of ['A', 'B', 'C']) {
            const wasOpen = !world.tickets.some((ticket) => ticket.id === ticketId && ticketBook(world.tickets, []).isDone(ticket));
            if (isLeading(later, next, ticketId) || (wasOpen && isLeading(manager, world, ticketId))) continue;
            const ofTicket = (list: string[]) => list.filter((entry) => entry.startsWith(ticketId));
            expect(ofTicket(doneOf(later, next))).toEqual(ofTicket(doneOf(manager, world)));
          }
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
        const open = [...inProgress, ...canStart, ...next.flat(), ...stuck].map(({ id }) => id).sort();
        const book = ticketBook(world.tickets, []);
        const led = world.tickets.filter((ticket) => !book.isDone(ticket) && isLeading(manager, world, ticket.id));
        expect(open).toEqual(led.map(({ id }) => id));
      }
    }),
    { numRuns: 500 },
  );
});

it('lists what the manager closed before the board went to another one, also after the ticket is open again', () => {
  const actions: Step[] = [
    { name: 'First', target: 'board', ticket: 'A', column: 'done', action: 'lead' },
    { name: 'First', target: 'board', ticket: 'A', column: 'done', action: 'move' },
    { name: 'First', target: 'board', ticket: 'A', column: 'done', action: 'archive' },
    { name: 'Second', target: 'board', ticket: 'A', column: 'done', action: 'lead' },
    { name: 'Second', target: 'board', ticket: 'A', column: 'doing', action: 'move' },
    { name: 'Second', target: 'board', ticket: 'B', column: 'done', action: 'move' },
  ];
  const world = actions.reduce((before, item, index) => follow(before, item, momentOf(index)), START_WORLD);
  const [first, second] = world.managers as [Manager, Manager];
  expect(doneOf(first, world)).toEqual([`A ${momentOf(1)}`]);
  expect(doneOf(second, world)).toEqual([`B ${momentOf(5)}`]);
  expect(planOf(second, world).inProgress.map(({ id }) => id)).toEqual(['A']);
});

it('leaves a closed ticket in the plan of the manager who led its design then, and gives the open work to the new one', () => {
  const actions: Step[] = [
    { name: 'First', target: 'design', ticket: 'C', column: 'done', action: 'lead' },
    { name: 'First', target: 'design', ticket: 'C', column: 'done', action: 'move' },
    { name: 'Second', target: 'design', ticket: 'C', column: 'done', action: 'lead' },
  ];
  const world = actions.reduce((before, item, index) => follow(before, item, momentOf(index)), START_WORLD);
  const [first, second] = world.managers as [Manager, Manager];
  expect([doneOf(first, world), doneOf(second, world)]).toEqual([[`C ${momentOf(1)}`], []]);
  const again = follow(world, { name: 'Second', target: 'design', ticket: 'C', column: 'doing', action: 'move' }, momentOf(3));
  expect(doneOf(first, again)).toEqual([`C ${momentOf(1)}`]);
  expect(planOf(second, again).inProgress.map(({ id }) => id)).toEqual(['C']);
});
