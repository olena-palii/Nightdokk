import fc from 'fast-check';
import { expect, it } from 'vitest';
import { blockedTaskCount } from './dependencies';
import { ticketBook } from './ticketBook';
import { newTicket } from './tickets';
import { boardColumns, type Ticket } from './types';
import { openRows, workPlan } from './workPlan';

const IDS = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];

const ticket = fc.record({
  column: fc.constantFrom(...boardColumns),
  wontDo: fc.boolean(),
  priority: fc.constantFrom('P0' as const, 'P2' as const, null),
  parent: fc.option(fc.nat(), { freq: 2 }),
  waitsFor: fc.array(fc.nat(), { maxLength: 2 }),
  day: fc.constantFrom('2026-12-11', '2026-12-13'),
});

const tickets = fc.array(ticket, { maxLength: IDS.length }).map((plans) =>
  plans.map(({ column, wontDo, priority, parent, waitsFor, day }, index): Ticket => {
    const earlier = (choice: number) => IDS[choice % index] ?? '';
    const parentId = parent === null || index === 0 ? null : earlier(parent);
    const id = IDS[index] ?? '';
    return newTicket({
      id,
      key: id,
      boardId: 'board',
      title: id,
      priority,
      parentId,
      waitsFor: parentId !== null || index === 0 ? [] : [...new Set(waitsFor.map(earlier))],
      work: { kind: 'human', column, ...(wontDo ? { wontDo } : {}) },
      history: [{ at: `${day} 10:00`, from: null, to: column, by: 'You', reason: 'Created' }],
    });
  }),
);

it('puts every ticket without parts in exactly one part of the plan, by its status', () => {
  fc.assert(
    fc.property(tickets, (all) => {
      const book = ticketBook(all, []);
      const { done, inProgress, canStart, next, stuck } = workPlan(all, book);
      const finished = done.map(({ ticket }) => ticket);
      const parts = [finished, inProgress, canStart, ...next, stuck];
      const listed = parts.flat();
      expect(new Set(listed).size).toBe(listed.length);
      for (const item of all) {
        const column = book.columnOf(item);
        const isRow = book.partsOf(item).length === 0 || column === 'review' || column === 'done';
        expect(listed.includes(item)).toBe(isRow);
      }
      const open = all.filter((item) => book.columnOf(item) !== 'done' && listed.includes(item));
      expect(openRows(all, book)).toEqual(open);
      const columnsOf = (items: readonly Ticket[]) => new Set(items.map(book.columnOf));
      expect([...columnsOf(finished)].filter((column) => column !== 'done')).toEqual([]);
      expect([...columnsOf(inProgress)].filter((column) => column !== 'doing' && column !== 'review')).toEqual([]);
      expect([...columnsOf(canStart)].filter((column) => column !== 'ready')).toEqual([]);
      expect([...columnsOf([...next.flat(), ...stuck])].filter((column) => column !== 'backlog')).toEqual([]);
      const times = done.map(({ change }) => change.at);
      expect(times).toEqual([...times].sort().reverse());
      expect(next.every((items) => items.length > 0)).toBe(true);
    }),
  );
});

it('puts a waiting ticket in a later step than what it waits for, and last what cannot get free by itself', () => {
  fc.assert(
    fc.property(tickets, (all) => {
      const book = ticketBook(all, []);
      const { next, stuck } = workPlan(all, book);
      const stepOf = (item: Ticket) => next.findIndex((step) => step.includes(item));
      next.forEach((step, index) => {
        for (const item of step) {
          const before = book.workBefore(item);
          expect(before.every((other) => stepOf(other) < index)).toBe(true);
          expect(before.some((other) => book.isDone(other) || stuck.includes(other))).toBe(false);
        }
      });
      for (const item of stuck) expect(book.workBefore(item).some((other) => book.isDone(other) || stuck.includes(other))).toBe(true);
    }),
  );
});

it('puts the higher priority first in each part, and with the same priority the ticket that unblocks more', () => {
  fc.assert(
    fc.property(tickets, (all) => {
      const book = ticketBook(all, []);
      const { inProgress, canStart, next, stuck } = workPlan(all, book);
      const rank = ({ priority }: Ticket) => ['P0', 'P2', null].indexOf(priority);
      const unblocks = ({ id }: Ticket) => blockedTaskCount(id, all, book.isDone);
      for (const part of [inProgress, canStart, ...next, stuck]) {
        part.slice(1).forEach((item, index) => {
          const above = part[index] as Ticket;
          expect(rank(above)).toBeLessThanOrEqual(rank(item));
          if (rank(above) === rank(item)) expect(unblocks(above)).toBeGreaterThanOrEqual(unblocks(item));
        });
      }
    }),
  );
});
