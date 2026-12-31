import fc from 'fast-check';
import { expect, it } from 'vitest';
import {
  acceptProof,
  addIdea,
  approvalRefusal,
  approveDesign,
  byNewest,
  designStatuses,
  EVERY_DESIGN,
  isClosed,
  managerOptions,
  managerOf,
  matchesDesign,
  mentionedIn,
  moveDesign,
  moveRefusal,
  proofOf,
  reopenStatus,
  tagChoices,
  updatedAt,
  waitsForYou,
  withdrawIdea,
  withoutFullGroups,
  writeDesign,
  type Design,
  type DesignBook,
} from './designs';
import { updateById } from './lists';
import { changesToApprove, criteriaOf, currentVersion, designSections, lastApproval, textOf, writeSection } from './designText';
import { INITIAL_DESIGNS, LAST_DESIGN_NUMBER } from '@/mocks/designs';

const AT = '2026-12-13 23:59';
const BOOK: DesignBook = { designs: INITIAL_DESIGNS, lastNumber: LAST_DESIGN_NUMBER };

const action = fc.oneof(
  fc.record({
    do: fc.constant('write' as const),
    section: fc.constantFrom(...designSections),
    body: fc.constantFrom('', '- A new line', '- Another line'),
    small: fc.boolean(),
  }),
  fc.record({ do: fc.constant('approve' as const) }),
  fc.record({ do: fc.constant('accept' as const) }),
  fc.record({ do: fc.constant('prove' as const) }),
  fc.record({ do: fc.constant('move' as const), status: fc.constantFrom(...designStatuses), text: fc.constantFrom('', ' ', 'Because') }),
);
type Action = typeof action extends fc.Arbitrary<infer T> ? T : never;

function withProofs(design: Design): Design {
  if (isClosed(design)) return design;
  const proofs = criteriaOf(textOf(design)).map((criterion, index) => ({
    id: `proof-${String(index)}`,
    title: criterion,
    refs: '',
    claim: '',
    state: 'review' as const,
    evidence: null,
    criterion,
  }));
  return { ...design, proofs };
}

function act(design: Design, next: Action): Design {
  switch (next.do) {
    case 'write': {
      const text = writeSection(textOf(design), next.section, next.body);
      return writeDesign(design, { text, author: 'Manager', reason: '', at: AT, ...(next.small ? { small: true } : {}) });
    }
    case 'approve':
      return approveDesign(design, currentVersion(design), AT);
    case 'accept':
      return design.proofs.reduce((item, { id }) => acceptProof(item, id), design);
    case 'prove':
      return withProofs(design);
    case 'move':
      return moveDesign(design, next.status, next.text, AT);
  }
}

const anyDesign = fc
  .tuple(fc.constantFrom(...INITIAL_DESIGNS), fc.array(action, { maxLength: 12 }))
  .map(([design, actions]) => actions.reduce(act, design));

const ALLOWED = [
  'idea>design',
  'idea>cancelled',
  'design>in_progress',
  'design>cancelled',
  'in_progress>implemented',
  'in_progress>cancelled',
  'implemented>in_progress',
  'cancelled>idea',
  'cancelled>design',
];

it('changes the status only by the named steps', () => {
  fc.assert(
    fc.property(anyDesign, action, (before, next) => {
      const after = act(before, next);
      if (after.status !== before.status) expect(ALLOWED).toContain(`${before.status}>${after.status}`);
    }),
  );
});

it('can take every named step', () => {
  const seen = new Set<string>();
  const steps: Action[] = [
    { do: 'write', section: 'Goal', body: '- A new line', small: false },
    { do: 'write', section: 'Acceptance criteria', body: '- A new line', small: false },
    { do: 'approve' },
    { do: 'prove' },
    { do: 'accept' },
  ];
  for (const design of INITIAL_DESIGNS) {
    for (const status of designStatuses) {
      const ready = steps.reduce(act, design);
      const after = act(ready, { do: 'move', status, text: 'Because' });
      if (after.status !== design.status) seen.add(`${design.status}>${after.status}`);
    }
  }
  expect([...seen].sort()).toEqual([...ALLOWED].sort());
});

it('never changes anything in a closed design until it is reopened', () => {
  fc.assert(
    fc.property(fc.constantFrom(...INITIAL_DESIGNS.filter(isClosed)), fc.array(action, { maxLength: 8 }), (closed, actions) => {
      const staying = actions.filter((next) => next.do !== 'move' || next.status !== reopenStatus(closed));
      expect(staying.reduce(act, closed)).toEqual(closed);
    }),
  );
});

it('is implemented only with an accepted proof of every criterion, approved text and a word on what differs', () => {
  fc.assert(
    fc.property(anyDesign, (design) => {
      if (design.status !== 'implemented') return;
      const criteria = criteriaOf(textOf(design));
      expect(criteria.length).toBeGreaterThan(0);
      expect(criteria.filter((criterion) => proofOf(design, criterion)?.state !== 'proven')).toEqual([]);
      expect(lastApproval(design)).not.toBeNull();
      expect(changesToApprove(design)).toEqual([]);
      expect(design.closing?.text.trim()).toBeTruthy();
    }),
  );
});

it('neither starts nor finishes a design that was never approved', () => {
  const steps = fc.constantFrom(
    { from: 'design' as const, to: 'in_progress' as const },
    { from: 'in_progress' as const, to: 'implemented' as const },
  );
  fc.assert(
    fc.property(fc.constantFrom(...INITIAL_DESIGNS), steps, (design, { from, to }) => {
      const written = writeSection(writeSection(textOf(design), 'Goal', 'A goal'), 'Acceptance criteria', '- One');
      const open = withProofs({ ...design, status: from, approvals: [], versions: [{ text: written, author: 'You', reason: '', at: AT }] });
      const proven = act(open, { do: 'accept' });
      expect(moveRefusal(proven, to)).toBe('Approve the design first.');
      const approved = act(proven, { do: 'approve' });
      expect(moveRefusal({ ...approved, place: { kind: 'board', id: 'brd-1' } }, to)).toBeNull();
      expect(moveRefusal({ ...approved, place: null }, to)).toBe(to === 'in_progress' ? 'Choose its board or ticket first.' : null);
    }),
  );
});

it('says why whenever a design is closed', () => {
  fc.assert(
    fc.property(anyDesign, (design) => {
      if (isClosed(design)) expect(design.closing?.text.trim()).toBeTruthy();
    }),
  );
});

it('ends its history in its status, and starts every entry where the one before it ended', () => {
  fc.assert(
    fc.property(anyDesign, ({ status, history }) => {
      expect(history.at(-1)?.to).toBe(status);
      expect(history.map(({ from }) => from)).toEqual([null, ...history.slice(0, -1).map(({ to }) => to)]);
      expect(history.every(({ at, by, reason }) => [at, by, reason].every(Boolean))).toBe(true);
    }),
  );
});

it('goes back to work with its text and its reason when it is reopened', () => {
  fc.assert(
    fc.property(anyDesign, (design) => {
      const status = reopenStatus(design);
      expect(status !== null).toBe(isClosed(design));
      if (status === null) return;
      const reopened = moveDesign(design, status, '', AT);
      const opened = { at: AT, from: design.status, to: status, by: 'You', reason: 'Opened again' };
      expect(reopened).toEqual({ ...design, status, workedAt: AT, history: [...design.history, opened] });
      expect(isClosed(reopened)).toBe(false);
    }),
  );
});

it('has no proof for a criterion once its words changed', () => {
  fc.assert(
    fc.property(fc.constantFrom(...INITIAL_DESIGNS.filter((design) => !isClosed(design))), (design) => {
      const criteria = criteriaOf(textOf(design)).map((criterion) => `${criterion}, always`);
      const text = writeSection(textOf(design), 'Acceptance criteria', criteria.map((criterion) => `- ${criterion}`).join('\n'));
      const after = writeDesign(act(design, { do: 'accept' }), { text, author: 'Manager', reason: '', at: AT });
      expect(criteriaOf(textOf(after)).filter((criterion) => proofOf(after, criterion) !== null)).toEqual([]);
    }),
  );
});

it('waits for the user only while the design is open and has a goal and criteria', () => {
  fc.assert(
    fc.property(anyDesign, (design) => {
      if (waitsForYou(design)) expect(['design', 'in_progress']).toContain(design.status);
      for (const text of ['Only words', '## Goal\n\nA goal', '## Acceptance criteria\n\n- One']) {
        expect(waitsForYou({ ...design, approvals: [], versions: [{ text, author: 'You', reason: '', at: AT }] })).toBe(false);
      }
    }),
  );
});

const bookStep = fc.oneof(
  fc.record({ text: fc.constantFrom('Text', 'Like design-12.', 'More than design-1 and design-28') }),
  fc.record({ number: fc.integer({ min: 12, max: 60 }) }),
);

it('never gives an id twice, whatever is added and withdrawn', () => {
  fc.assert(
    fc.property(fc.array(bookStep, { maxLength: 12 }), (steps) => {
      const given = INITIAL_DESIGNS.map(({ id }) => id);
      let book = BOOK;
      for (const next of steps) {
        if ('text' in next) {
          book = addIdea(book, { title: 'New', projectId: 'nightdokk', text: next.text }, AT);
          given.push(`design-${String(book.lastNumber)}`);
        } else book = withdrawIdea(book, `design-${String(next.number)}`);
      }
      expect(new Set(given).size).toBe(given.length);
      expect(new Set(book.designs.map(({ id }) => id)).size).toBe(book.designs.length);
    }),
  );
});

it('gives every new idea an id of its own and puts it first', () => {
  fc.assert(
    fc.property(fc.array(fc.constantFrom('Text', ' Like design-12. '), { maxLength: 8 }), (texts) => {
      let book = BOOK;
      for (const text of texts) {
        book = addIdea(book, { title: ' New ', projectId: 'nightdokk', text }, AT);
        const history = [{ at: AT, from: null, to: 'idea', by: 'You', reason: 'Created' }];
        expect(book.designs[0]).toMatchObject({ id: `design-${String(book.lastNumber)}`, title: 'New', status: 'idea', history });
      }
      expect(new Set(book.designs.map(({ id }) => id)).size).toBe(INITIAL_DESIGNS.length + texts.length);
    }),
  );
});

it('finds the designs that mention another one by its whole id', () => {
  const { designs } = addIdea(BOOK, { title: 'New', projectId: 'nightdokk', text: 'Like design-123, after design-28.' }, AT);
  const mentions = (id: string) => mentionedIn(designs, id).map((design) => design.id);
  expect(mentions('design-28')).toEqual(['design-44']);
  expect(mentions('design-12')).toEqual(['design-34', 'design-41']);
});

it('withdraws only an idea nobody has worked on', () => {
  fc.assert(
    fc.property(anyDesign, (design) => {
      const book = { designs: updateById(INITIAL_DESIGNS, design.id, () => design), lastNumber: LAST_DESIGN_NUMBER };
      const left = withdrawIdea(book, design.id).designs.length;
      expect(left).toBe(design.status === 'idea' && design.versions.length === 1 ? INITIAL_DESIGNS.length - 1 : INITIAL_DESIGNS.length);
    }),
  );
});

it('puts every design under exactly one status and one manager filter', () => {
  fc.assert(
    fc.property(anyDesign, (design) => {
      expect(designStatuses.filter((status) => matchesDesign(design, { ...EVERY_DESIGN, status }))).toEqual([design.status]);
      const managers = managerOptions(INITIAL_DESIGNS).filter(({ value }) => matchesDesign(design, { ...EVERY_DESIGN, manager: value }));
      expect(managers.map(({ label }) => label)).toEqual(['Any manager', managerOf(design) ?? 'No manager']);
    }),
  );
});

it('finds a design by any chosen area and any chosen feature, but needs both groups to match', () => {
  const groups = fc.record({ areas: fc.subarray(['data', 'infra', 'ui']), features: fc.subarray(['inbox', 'statements']) });
  const fits = (own: string[], wanted: string[]) => wanted.length === 0 || own.some((name) => wanted.includes(name));
  fc.assert(
    fc.property(anyDesign, groups, groups, (design, own, wanted) => {
      const tags = [...own.areas.map((name) => `area/${name}`), ...own.features.map((name) => `feature/${name}`)];
      expect(matchesDesign({ ...design, tags }, { ...EVERY_DESIGN, ...wanted })).toBe(
        fits(own.areas, wanted.areas) && fits(own.features, wanted.features),
      );
    }),
  );
});

it('keeps a chosen value among the choices when no listed design has it', () => {
  const chosen = { ...EVERY_DESIGN, manager: 'manager:Gone', areas: ['gone'] };
  expect(tagChoices(INITIAL_DESIGNS, 'areas', chosen)).toEqual(['data', 'gone', 'infra', 'ui']);
  expect(managerOptions(INITIAL_DESIGNS, chosen.manager).map(({ label }) => label)).toContain('Gone');
});

it('lists the newest first', () => {
  fc.assert(
    fc.property(fc.array(anyDesign, { maxLength: 8 }), (designs) => {
      const times = [...designs].sort(byNewest).map(updatedAt);
      expect(times).toEqual([...times].sort().reverse());
    }),
  );
});

it('lists the same designs when every area is chosen as when none is, and keeps a partial choice', () => {
  const all = tagChoices(INITIAL_DESIGNS, 'areas', EVERY_DESIGN);
  fc.assert(
    fc.property(fc.uniqueArray(fc.constantFrom(...all)), (areas) => {
      const applied = withoutFullGroups({ ...EVERY_DESIGN, areas }, INITIAL_DESIGNS);
      expect(applied.areas).toEqual(areas.length === all.length ? [] : areas);
      if (areas.length === all.length) expect(INITIAL_DESIGNS.every((design) => matchesDesign(design, applied))).toBe(true);
    }),
  );
});

it('accepts only the chosen proof, and never in a closed design', () => {
  fc.assert(
    fc.property(anyDesign, fc.nat({ max: 5 }), (design, index) => {
      const chosen = design.proofs[index]?.id ?? 'proof-99';
      const after = acceptProof(design, chosen);
      if (isClosed(design)) expect(after).toEqual(design);
      expect(after.proofs.filter(({ id }) => id !== chosen)).toEqual(design.proofs.filter(({ id }) => id !== chosen));
      for (const criterion of criteriaOf(textOf(after))) {
        const [before, now] = [proofOf(design, criterion), proofOf(after, criterion)];
        if (!isClosed(design) && before?.id === chosen && before.state === 'review') expect(now?.state).toBe('proven');
        else expect(now).toEqual(before);
      }
    }),
  );
});

it('waits for nothing after the user approves the current text', () => {
  fc.assert(
    fc.property(anyDesign, (design) => {
      const after = approveDesign(design, currentVersion(design), AT);
      if (approvalRefusal(design) !== null) expect(after).toEqual(design);
      else {
        expect(changesToApprove(after)).toEqual([]);
        expect(waitsForYou(after)).toBe(false);
      }
    }),
  );
});
