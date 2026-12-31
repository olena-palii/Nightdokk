import fc from 'fast-check';
import { expect, it } from 'vitest';
import { INITIAL_DESIGNS } from '@/mocks/designs';
import { INITIAL_BOARDS } from '@/mocks/mockData';
import { designOfTicket, placeRefusal, ticketsOfDesign } from './designPlaces';
import { moveDesign, type Design, type DesignPlace } from './designs';
import { newTicket } from './tickets';

const [seed] = INITIAL_DESIGNS as [Design, ...Design[]];
const [home, away] = [
  { ...INITIAL_BOARDS[0], id: 'home', key: 'A-1', projectId: 'a' },
  { ...INITIAL_BOARDS[0], id: 'away', key: 'B-1', projectId: 'b' },
] as typeof INITIAL_BOARDS;
const boards = [home, away].flatMap((board) => (board ? [board] : []));
const ticket = (id: string, parentId: string | null, boardId = 'home') => newTicket({ id, key: `T-${id}`, boardId, title: id, parentId });
const tickets = [ticket('1', null), ticket('2', '1'), ticket('3', '2'), ticket('4', null), ticket('5', null, 'away')];
const above: Record<string, readonly string[]> = { 1: ['1'], 2: ['2', '1'], 3: ['3', '2', '1'], 4: ['4'], 5: ['5'] };

const place = fc.constantFrom<DesignPlace>(
  ...boards.map(({ id }) => ({ kind: 'board' as const, id })),
  ...tickets.map(({ id }) => ({ kind: 'ticket' as const, id })),
);
const design = (id: string, projectId: string): Design => ({ ...seed, id, projectId, status: 'design', place: null });
const START = [design('design-1', 'a'), design('design-2', 'a'), design('design-3', 'b')];
const step = fc.record({ index: fc.nat({ max: 2 }), place, cancel: fc.boolean() });

function follow(steps: readonly { index: number; place: DesignPlace; cancel: boolean }[]): Design[] {
  let designs = START;
  for (const { index, place: next, cancel } of steps) {
    designs = designs.map((item, position) => {
      if (position !== index) return item;
      if (cancel) return moveDesign(item, 'cancelled', 'Because', '2026-12-13 10:00');
      return placeRefusal(item, next, { designs, boards, tickets }) === null ? { ...item, place: next } : item;
    });
  }
  return designs;
}

it('gives a place to one design at most, in the project of the design', () => {
  fc.assert(
    fc.property(fc.array(step, { maxLength: 12 }), (steps) => {
      const designs = follow(steps);
      const taken = designs.flatMap((item) => (item.place ? [`${item.place.kind} ${item.place.id}`] : []));
      expect(new Set(taken).size).toBe(taken.length);
      for (const item of designs) {
        if (item.status === 'cancelled') expect(item.place).toBeNull();
        if (!item.place) continue;
        const { id, kind } = item.place;
        const boardId = kind === 'board' ? id : tickets.find((other) => other.id === id)?.boardId;
        expect(boards.find((board) => board.id === boardId)?.projectId).toBe(item.projectId);
      }
    }),
  );
});

it('finds the design of the nearest ticket above, and of the board only when no ticket above has one', () => {
  fc.assert(
    fc.property(fc.array(step, { maxLength: 12 }), fc.constantFrom(...tickets), (steps, chosen) => {
      const designs = follow(steps);
      const ofTicket = (id: string) => designs.find((item) => item.place?.kind === 'ticket' && item.place.id === id);
      const nearest = (above[chosen.id] ?? []).map(ofTicket).find(Boolean);
      const ofBoard = designs.find((item) => item.place?.kind === 'board' && item.place.id === chosen.boardId);
      expect(designOfTicket(chosen, { designs, tickets })).toBe(nearest ?? ofBoard ?? null);
    }),
  );
});

it('says why a place is not possible', () => {
  const [first, second, other] = START as [Design, Design, Design];
  const at: DesignPlace = { kind: 'ticket', id: '1' };
  const designs = [{ ...first, place: at }, second, other];
  expect(placeRefusal(second, at, { designs, boards, tickets })).toBe('T-1 already has the design design-1.');
  expect(placeRefusal(other, at, { designs, boards, tickets })).toBe('T-1 is in another project than design-3.');
  expect(placeRefusal({ ...second, status: 'implemented' }, at, { designs, boards, tickets })).toBe('A closed design does not change.');
});

it('gives every ticket to its design, and to no other', () => {
  fc.assert(
    fc.property(fc.array(step, { maxLength: 12 }), (steps) => {
      const designs = follow(steps);
      for (const item of tickets) {
        const holders = designs.filter((each) => ticketsOfDesign(each, { designs, tickets }).includes(item));
        expect(holders).toEqual([designOfTicket(item, { designs, tickets })].filter((found) => found !== null));
      }
    }),
  );
});
