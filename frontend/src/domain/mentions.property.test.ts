import fc from 'fast-check';
import { expect, it } from 'vitest';
import { INITIAL_DESIGNS } from '@/mocks/designs';
import { textOf, writeSection } from './designText';
import { writeDesign, type Design } from './designs';
import { mentionsOf } from './mentions';
import { described } from './tickets';
import type { Ticket } from './types';

const AT = '2026-12-14 10:00';
const IDS = ['design-1', 'design-12', 'design-123'];
const open = INITIAL_DESIGNS.find(({ status }) => status === 'design');
if (!open) throw new Error('The example data has no design to write in.');

const designs: readonly Design[] = IDS.map((id) => ({ ...open, id, versions: [{ text: '', author: 'You', reason: '', at: AT }] }));
const ticket: Ticket = {
  id: 'tsk-1',
  key: 'ND-1',
  title: 'A ticket',
  boardId: 'brd-1',
  parentId: null,
  priority: null,
  waitsFor: [],
  work: { kind: 'human', column: 'ready' },
};

const ids = fc.uniqueArray(fc.constantFrom(...IDS));
const change = fc.oneof(
  fc.record({ place: fc.constant('description' as const), ids }),
  fc.record({ place: fc.constant('comment' as const), ids }),
  fc.record({ place: fc.constant('no comments' as const), ids: fc.constant<string[]>([]) }),
  fc.record({ place: fc.constantFrom(...IDS), ids }),
);
const sentence = (named: readonly string[]) => `Text about ${named.map((id) => `${id}, `).join('')}and more.`;

it('lists exactly the tickets and designs whose latest text has the id', () => {
  fc.assert(
    fc.property(fc.array(change, { maxLength: 12 }), (changes) => {
      let current = { ticket, designs };
      let description: readonly string[] = [];
      let comments: string[] = [];
      const written = new Map<string, readonly string[]>();
      for (const { place, ids: named } of changes) {
        const text = sentence(named);
        if (place === 'description') {
          description = named;
          current = { ...current, ticket: { ...current.ticket, versions: described(current.ticket, { text, author: 'You', at: AT }) } };
        } else if (place === 'comment') {
          comments = [...comments, ...named];
          const added = { id: `cmt-${String(comments.length)}`, kind: 'note' as const, author: 'You', createdMinAgo: 0, text };
          current = { ...current, ticket: { ...current.ticket, comments: [...(current.ticket.comments ?? []), added] } };
        } else if (place === 'no comments') {
          comments = [];
          current = { ...current, ticket: { ...current.ticket, comments: [] } };
        } else {
          written.set(place, named);
          const rewrite = (design: Design) =>
            writeDesign(design, { text: writeSection(textOf(design), 'Design', text), author: 'You', reason: '', at: AT });
          current = { ...current, designs: current.designs.map((design) => (design.id === place ? rewrite(design) : design)) };
        }
        for (const id of IDS) {
          const found = mentionsOf(id, { designs: current.designs, tickets: [current.ticket] });
          expect(found.tickets.map(({ key }) => key)).toEqual(description.includes(id) || comments.includes(id) ? ['ND-1'] : []);
          expect(found.designs.map((design) => design.id)).toEqual(IDS.filter((other) => other !== id && written.get(other)?.includes(id)));
        }
      }
    }),
  );
});
