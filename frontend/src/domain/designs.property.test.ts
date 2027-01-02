import fc from 'fast-check';
import { expect, it } from 'vitest';
import {
  addIdea,
  approvalRefusal,
  approveDesign,
  byNewest,
  designState,
  designStates,
  EVERY_DESIGN,
  managerOptions,
  matchesDesign,
  openQuestions,
  proofOf,
  tagChoices,
  updatedAt,
  waitsForYou,
  withoutFullGroups,
  writeDesign,
  type Design,
  type DesignBook,
  type DesignFilter,
} from './designs';
import { changesToApprove, criteriaOf, currentVersion, designSections, lastApproval, textOf, writeSection } from './designText';
import type { Run } from './types';
import { INITIAL_RUNS } from '@/mocks/mockData';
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
  fc.record({ do: fc.constant('finish' as const) }),
  fc.record({ do: fc.constant('reopen' as const) }),
);
type Action = typeof action extends fc.Arbitrary<infer T> ? T : never;

interface World {
  design: Design;
  runs: readonly Run[];
  finished: boolean;
}

const startOf = (design: Design): World => ({ design, runs: INITIAL_RUNS, finished: false });

const NEW_RUN = 9000;

function withProofs({ design, runs, finished }: World): World {
  const criteria = criteriaOf(textOf(design)).map((text) => ({
    text,
    design: design.id,
    proof: { claim: 'Claim', evidence: { kind: 'test' as const, name: 'name' } },
  }));
  const proving: Run = {
    ...(INITIAL_RUNS[0] as Run),
    id: `run-${String(NEW_RUN + runs.length)}`,
    status: { state: 'completed' },
    pr: {
      number: 1,
      title: 'Change',
      state: 'open',
      checks: { passed: 1, failed: 0, pending: 0 },
      review: 'awaiting_you',
      conflict: false,
      unresolvedComments: 0,
      unavailableReason: null,
    },
    review: { summary: '', blocks: [], criteria },
  };
  return { design, finished, runs: [...runs, proving] };
}

const approved = (run: Run): Run => (run.pr ? { ...run, pr: { ...run.pr, review: 'approved' } } : run);

function act(world: World, next: Action): World {
  const { design, runs, finished } = world;
  switch (next.do) {
    case 'write': {
      const text = writeSection(textOf(design), next.section, next.body);
      const version = { text, author: 'Manager', reason: '', at: AT, ...(next.small ? { small: true as const } : {}) };
      return { ...world, design: writeDesign(design, version, finished) };
    }
    case 'approve':
      return { ...world, design: approveDesign(design, currentVersion(design), AT, finished) };
    case 'accept':
      return { ...world, runs: runs.map(approved) };
    case 'prove':
      return withProofs(world);
    case 'finish':
      return { ...world, finished: true };
    case 'reopen':
      return { ...world, finished: false };
  }
}

const anyWorld = fc
  .tuple(fc.constantFrom(...INITIAL_DESIGNS), fc.array(action, { maxLength: 12 }))
  .map(([design, actions]) => actions.reduce(act, startOf(design)));
const anyDesign = anyWorld.map(({ design }) => design);

it('never changes anything while the story of the design is done', () => {
  fc.assert(
    fc.property(anyDesign, fc.array(action, { maxLength: 8 }), (design, actions) => {
      const staying = actions.filter((next) => next.do !== 'reopen');
      const closed = { ...startOf(design), finished: true };
      expect(staying.reduce(act, closed).design).toEqual(design);
      expect([openQuestions(design, true), waitsForYou(design, true)]).toEqual([[], false]);
    }),
  );
});

it('has no proof for a point once its words changed', () => {
  fc.assert(
    fc.property(fc.constantFrom(...INITIAL_DESIGNS), (design) => {
      const proved = withProofs(startOf(design));
      const criteria = criteriaOf(textOf(design)).map((criterion) => `${criterion}, always`);
      const text = writeSection(textOf(design), 'Done when', criteria.map((criterion) => `- ${criterion}`).join('\n'));
      const after = writeDesign(design, { text, author: 'Manager', reason: '', at: AT }, false);
      expect(criteriaOf(textOf(after)).filter((criterion) => proofOf(after, criterion, proved.runs) !== null)).toEqual([]);
    }),
  );
});

it('waits for the user only when the text has a goal and criteria', () => {
  fc.assert(
    fc.property(anyDesign, (design) => {
      for (const text of ['Only words', '## Goal\n\nA goal', '## Done when\n\n- One']) {
        const versions = [{ text, author: 'You', reason: '', at: AT }];
        expect(waitsForYou({ ...design, approvals: [], questions: [], versions }, false)).toBe(false);
      }
    }),
  );
});

it('waits for the user and refuses the approval while a question is open', () => {
  fc.assert(
    fc.property(anyDesign, (design) => {
      if (openQuestions(design, false).length === 0) return;
      expect(waitsForYou(design, false)).toBe(true);
      expect(approveDesign(design, currentVersion(design), AT, false)).toEqual(design);
    }),
  );
});

it('says one state: it waits for the user, or else it is approved or a draft', () => {
  fc.assert(
    fc.property(anyWorld, ({ design, finished }) => {
      const approvedOrDraft = lastApproval(design) && changesToApprove(design).length === 0 ? 'approved' : 'draft';
      expect(designState(design, finished)).toBe(waitsForYou(design, finished) ? 'waiting' : approvedOrDraft);
    }),
  );
});

it('gives every new idea an id of its own and a story, and puts it first', () => {
  fc.assert(
    fc.property(fc.array(fc.constantFrom('Text', ' Like design-12. '), { maxLength: 8 }), (texts) => {
      let book = BOOK;
      for (const [index, text] of texts.entries()) {
        const storyId = `st-new-${String(index)}`;
        book = addIdea(book, { title: ' New ', projectId: 'nightdokk', storyId, text }, AT);
        expect(book.designs[0]).toMatchObject({ id: `design-${String(book.lastNumber)}`, title: 'New', storyId, approvals: [] });
        expect(designState(book.designs[0] as Design, false)).toBe('draft');
      }
      expect(new Set(book.designs.map(({ id }) => id)).size).toBe(INITIAL_DESIGNS.length + texts.length);
    }),
  );
});

const filtered = (design: Design, filter: Partial<DesignFilter>, leader: string | null = null, finished = false) =>
  matchesDesign(design, { leader, finished }, { ...EVERY_DESIGN, ...filter });

it('puts every design under exactly one state and one manager filter', () => {
  fc.assert(
    fc.property(anyDesign, fc.boolean(), fc.constantFrom('First', 'Second', null), (design, finished, leader) => {
      expect(designStates.filter((state) => filtered(design, { state }, leader, finished))).toEqual([designState(design, finished)]);
      const managers = managerOptions(['First', null, 'Second', 'First']).filter(({ value }) =>
        filtered(design, { manager: value }, leader),
      );
      expect(managers.map(({ label }) => label)).toEqual(['Any manager', leader ?? 'No manager']);
    }),
  );
});

it('finds a design by any chosen area and any chosen feature, but needs both groups to match', () => {
  const groups = fc.record({ areas: fc.subarray(['data', 'infra', 'ui']), features: fc.subarray(['inbox', 'statements']) });
  const fits = (own: string[], wanted: string[]) => wanted.length === 0 || own.some((name) => wanted.includes(name));
  fc.assert(
    fc.property(anyDesign, groups, groups, (design, own, wanted) => {
      const tags = [...own.areas.map((name) => `area/${name}`), ...own.features.map((name) => `feature/${name}`)];
      expect(filtered({ ...design, tags }, wanted)).toBe(fits(own.areas, wanted.areas) && fits(own.features, wanted.features));
    }),
  );
});

it('keeps a chosen value among the choices when no listed design has it', () => {
  const chosen = { ...EVERY_DESIGN, manager: 'manager:Gone', areas: ['gone'] };
  expect(tagChoices(INITIAL_DESIGNS, 'areas', chosen)).toEqual(['data', 'gone', 'infra', 'ui']);
  expect(managerOptions(['First', null], chosen.manager).map(({ label }) => label)).toContain('Gone');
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
      if (areas.length === all.length) expect(INITIAL_DESIGNS.every((design) => filtered(design, applied))).toBe(true);
    }),
  );
});

it('waits for nothing after the user approves the current text', () => {
  fc.assert(
    fc.property(anyDesign, (design) => {
      const after = approveDesign(design, currentVersion(design), AT, false);
      if (approvalRefusal(design, false) !== null) expect(after).toEqual(design);
      else {
        expect(changesToApprove(after)).toEqual([]);
        expect(waitsForYou(after, false)).toBe(false);
      }
    }),
  );
});
