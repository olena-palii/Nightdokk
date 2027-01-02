import fc from 'fast-check';
import { expect, it } from 'vitest';
import { INITIAL_DESIGNS } from '@/mocks/designs';
import { INITIAL_MANAGERS } from '@/mocks/managers';
import { designFinished, designOfStory, designOfTicket, managerOfDesign, storyOfDesign, ticketsOfDesign } from './designStories';
import type { Design } from './designs';
import type { Manager } from './managers';
import { newTicket } from './tickets';
import { boardColumns, type TicketType } from './types';

const [seed] = INITIAL_DESIGNS as [Design, ...Design[]];
const [seedManager] = INITIAL_MANAGERS as [Manager, ...Manager[]];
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

const design = (id: string, storyId: string): Design => ({ ...seed, id, storyId });
const designsOn = fc
  .shuffledSubarray(['1', '2', '3', '4', '5', '6', 'gone'], { maxLength: 4 })
  .map((stories) => stories.map((storyId, index) => design(`design-${String(index + 1)}`, storyId)));

it('shows on every ticket the nearest design above it, and lists the ticket only there', () => {
  fc.assert(
    fc.property(designsOn, (designs) => {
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
  const leads = ['gone', '3', '2', '6'].map((storyId) => managerOfDesign(design('design-1', storyId), { managers, tickets })?.id);
  expect(leads).toEqual([undefined, 'lead', 'lead', undefined]);
  expect(storyOfDesign(design('design-1', '1'), tickets)?.id).toBe('1');
});

it('is finished exactly when its story is done', () => {
  fc.assert(
    fc.property(fc.constantFrom(...boardColumns), (column) => {
      const moved = tickets.map((item) => (item.id === '6' ? { ...item, work: { kind: 'human' as const, column } } : item));
      expect(designFinished(design('design-1', '6'), { tickets: moved, runs: [] })).toBe(column === 'done');
      expect(designFinished(design('design-1', 'gone'), { tickets: moved, runs: [] })).toBe(false);
    }),
  );
});
