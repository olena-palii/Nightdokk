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
  managerOptions,
  isClosed,
  matchesDesign,
  mentionedIn,
  proofOf,
  tagChoices,
  updatedAt,
  waitsForYou,
  withoutFullGroups,
  type DesignBook,
} from './designs';
import { changesToApprove, criteriaOf, currentVersion, textOf } from './designText';
import { INITIAL_DESIGNS, LAST_DESIGN_NUMBER } from '@/mocks/designs';

const AT = '2026-12-13 23:59';
const BOOK: DesignBook = { designs: INITIAL_DESIGNS, lastNumber: LAST_DESIGN_NUMBER };

const anyDesign = fc
  .record({
    design: fc.constantFrom(...INITIAL_DESIGNS),
    status: fc.constantFrom(...designStatuses),
    approved: fc.nat({ max: 9 }),
    workedAt: fc.constantFrom(null, '2026-12-01 10:00', '2026-12-13 08:00', AT),
  })
  .map(({ design, status, approved, workedAt }) => ({
    ...design,
    status,
    workedAt,
    approvals: approved > 0 && approved <= design.versions.length ? [{ version: approved, at: design.createdAt }] : [],
  }));

it('waits for the user only while the design is open and has a goal', () => {
  fc.assert(
    fc.property(anyDesign, (design) => {
      if (waitsForYou(design)) expect(['design', 'in_progress']).toContain(design.status);
      expect(waitsForYou({ ...design, approvals: [], versions: [{ text: 'Only words', author: 'You', reason: '', at: AT }] })).toBe(false);
    }),
  );
});

it('gives every new idea an id of its own and puts it first', () => {
  fc.assert(
    fc.property(fc.array(fc.constantFrom('Text', ' Like note-12. '), { maxLength: 8 }), (texts) => {
      let book = BOOK;
      for (const text of texts) {
        book = addIdea(book, { title: ' New ', projectId: 'nightdokk', text }, AT);
        expect(book.designs[0]).toMatchObject({ id: `note-${String(book.lastNumber)}`, title: 'New', status: 'idea' });
      }
      expect(new Set(book.designs.map(({ id }) => id)).size).toBe(INITIAL_DESIGNS.length + texts.length);
    }),
  );
});

it('puts every design under exactly one status and one manager filter', () => {
  fc.assert(
    fc.property(anyDesign, (design) => {
      expect(designStatuses.filter((status) => matchesDesign(design, { ...EVERY_DESIGN, status }))).toEqual([design.status]);
      const managers = managerOptions(INITIAL_DESIGNS).filter(({ value }) => matchesDesign(design, { ...EVERY_DESIGN, manager: value }));
      expect(managers.map(({ label }) => label)).toEqual(['Any manager', design.manager ?? 'No manager']);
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

it('finds the designs that mention another one by its whole id', () => {
  const { designs } = addIdea(BOOK, { title: 'New', projectId: 'nightdokk', text: 'Like note-123, after note-28.' }, AT);
  const mentions = (id: string) => mentionedIn(designs, id).map((design) => design.id);
  expect(mentions('note-28')).toEqual(['note-44']);
  expect(mentions('note-12')).toEqual(['note-34', 'note-41']);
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
