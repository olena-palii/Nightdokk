import fc from 'fast-check';
import { expect, it } from 'vitest';
import { INITIAL_DESIGNS } from '@/mocks/designs';
import { INITIAL_MANAGERS } from '@/mocks/managers';
import { INITIAL_BOARDS } from '@/mocks/mockData';
import {
  designOfStory,
  designOfTicket,
  managerOfDesign,
  storyOfDesign,
  storyRefusal,
  ticketsOfDesign,
  withStartedWork,
} from './designStories';
import { designStatuses, type Design } from './designs';
import type { Manager } from './managers';
import { newTicket } from './tickets';
import { withHistory } from './ticketHistory';
import { boardColumns, type Board, type Ticket, type TicketType } from './types';

const [seed] = INITIAL_DESIGNS as [Design, ...Design[]];
const [seedBoard] = INITIAL_BOARDS as [Board, ...Board[]];
const [seedManager] = INITIAL_MANAGERS as [Manager, ...Manager[]];
const boards: readonly Board[] = [
  { ...seedBoard, id: 'home', key: 'A-1', projectId: 'a' },
  { ...seedBoard, id: 'away', key: 'B-1', projectId: 'b' },
];
const ticket = (id: string, type: TicketType, parentId: string | null, boardId = 'home') =>
  newTicket({ id, key: `T-${id}`, boardId, title: id, parentId, type });
const tickets = [
  ticket('1', 'story', null),
  ticket('2', 'story', '1'),
  ticket('3', 'task', '2'),
  ticket('4', 'bug', '1'),
  ticket('5', 'task', null),
  ticket('6', 'story', null, 'away'),
];
const PATHS: Record<string, readonly string[]> = { 1: ['1'], 2: ['2', '1'], 3: ['3', '2', '1'], 4: ['4', '1'], 5: ['5'], 6: ['6'] };

const design = (id: string, projectId: string, fields: Partial<Design> = {}): Design => ({
  ...seed,
  id,
  projectId,
  status: 'design',
  storyId: null,
  ...fields,
});
const START = [design('design-1', 'a'), design('design-2', 'a'), design('design-3', 'b')];
const step = fc.record({
  id: fc.constantFrom(...START.map(({ id }) => id)),
  story: fc.constantFrom(...tickets),
  action: fc.constantFrom('choose' as const, 'choose' as const, 'remove' as const, 'close' as const),
});

interface Step {
  id: string;
  story: Ticket;
  action: 'choose' | 'remove' | 'close';
}

function after(designs: readonly Design[], { id, story, action }: Step): Design[] {
  return designs.map((item) => {
    if (item.id !== id) return item;
    if (action === 'remove') return { ...item, storyId: null };
    if (action === 'close') return { ...item, status: 'implemented' };
    return storyRefusal(item, story, { designs, tickets, boards }) === null ? { ...item, storyId: story.id } : item;
  });
}

it('gives a story one design at most and a design one story of its project, and a closed design no new one', () => {
  fc.assert(
    fc.property(fc.array(step, { maxLength: 15 }), (steps) => {
      let designs = START;
      for (const item of steps) {
        const next = after(designs, item);
        const chosen = next.flatMap(({ storyId }) => storyId ?? []);
        expect(new Set(chosen).size).toBe(chosen.length);
        for (const [index, { status, storyId, projectId }] of next.entries()) {
          const before = designs[index]?.storyId ?? null;
          if (before !== null || status === 'implemented') expect([before, null]).toContain(storyId);
          if (storyId === null) continue;
          expect(['1', '2', '6']).toContain(storyId);
          expect(storyId === '6' ? 'b' : 'a').toBe(projectId);
        }
        designs = next;
      }
    }),
  );
});

it('shows on every ticket the nearest design above it, and lists the ticket only there', () => {
  fc.assert(
    fc.property(fc.array(step, { maxLength: 12 }), (steps) => {
      const designs = steps.reduce(after, START);
      for (const item of tickets) {
        const nearest = (PATHS[item.id] ?? []).flatMap((id) => designs.filter(({ storyId }) => storyId === id))[0] ?? null;
        expect(designOfTicket(item, { designs, tickets })).toBe(nearest);
        expect(designs.filter((each) => ticketsOfDesign(each, { designs, tickets }).includes(item))).toEqual(nearest ? [nearest] : []);
        expect(designOfStory(item, designs)?.storyId ?? item.id).toBe(item.id);
      }
    }),
  );
});

it('gives a design the manager of the board of its story', () => {
  const managers: readonly Manager[] = [{ ...seedManager, id: 'lead', boardId: 'home' }];
  const leads = [null, '3', '2', '6', 'gone'].map(
    (storyId) => managerOfDesign(design('design-1', 'a', { storyId }), { managers, tickets })?.id,
  );
  expect(leads).toEqual([undefined, 'lead', 'lead', undefined, undefined]);
});

it('says why a design cannot be chosen', () => {
  const [story, inner, task, , , away] = tickets as [Ticket, Ticket, Ticket, Ticket, Ticket, Ticket];
  const taken = design('design-1', 'a', { storyId: '1' });
  const free = design('design-2', 'a');
  const refusal = (item: Design, target: Ticket) => storyRefusal(item, target, { designs: [taken, free], tickets, boards });
  expect(refusal(free, story)).toBe('T-1 already has the design design-1.');
  expect(refusal(taken, inner)).toBe('design-1 already has the story T-1.');
  expect(refusal(free, task)).toBe('T-3 is not a story.');
  expect(refusal(free, away)).toBe('T-6 is in another project than design-2.');
  expect(refusal({ ...free, status: 'cancelled' }, inner)).toBe('A closed design gets no new story.');
  expect(refusal({ ...taken, storyId: 'gone' }, inner)).toBeNull();
  expect(storyOfDesign(taken, tickets)).toBe(story);
});

it('puts a design in progress when a ticket of its story starts, and at no other moment', () => {
  const AT = '2026-12-14 10:00';
  const move = fc.record({ id: fc.constantFrom('3', '4', '5'), column: fc.constantFrom(...boardColumns) });
  const status = fc.constantFrom(...designStatuses);
  fc.assert(
    fc.property(fc.array(move, { minLength: 1, maxLength: 8 }), status, status, (moves, outerStatus, innerStatus) => {
      const start = [
        design('outer', 'a', { storyId: '1', status: outerStatus }),
        design('inner', 'a', { storyId: '2', status: innerStatus }),
      ];
      let designs: readonly Design[] = start;
      let before = withHistory({ tickets: [], runs: [] }, { tickets, runs: [] }, AT);
      const started = new Set<string>();
      for (const { id, column } of moves) {
        const from = before.find((item) => item.id === id)?.history?.at(-1)?.to;
        const moved = before.map((item) => (item.id === id ? { ...item, work: { kind: 'human' as const, column } } : item));
        const next = withHistory({ tickets: before, runs: [] }, { tickets: moved, runs: [] }, AT);
        designs = withStartedWork(designs, before, next, AT);
        if (column === 'doing' && from !== 'doing') started.add(id);
        const expected = (current: Design['status'], ticketId: string) =>
          current === 'design' && started.has(ticketId) ? 'in_progress' : current;
        expect(designs.map((item) => item.status)).toEqual([expected(outerStatus, '4'), expected(innerStatus, '3')]);
        before = next;
      }
      const changed = designs.filter((item, index) => item !== start[index]);
      for (const { history } of changed) expect(history.at(-1)).toMatchObject({ from: 'design', to: 'in_progress', by: 'Nightdokk' });
    }),
  );
});
