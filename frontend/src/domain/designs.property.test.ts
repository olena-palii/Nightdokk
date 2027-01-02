import fc from 'fast-check';
import { expect, it } from 'vitest';
import {
  addIdea,
  approvalRefusal,
  approveDesign,
  byNewest,
  designStatuses,
  EVERY_DESIGN,
  isClosed,
  managerOptions,
  matchesDesign,
  moveDesign,
  moveRefusal,
  openQuestions,
  proofOf,
  reopenStatus,
  tagChoices,
  updatedAt,
  waitsForYou,
  withoutFullGroups,
  writeDesign,
  type Design,
  type DesignBook,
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
  fc.record({
    do: fc.constant('move' as const),
    status: fc.constantFrom(...designStatuses),
    text: fc.constantFrom('', ' ', 'Because', 'Nothing.'),
  }),
);
type Action = typeof action extends fc.Arbitrary<infer T> ? T : never;

interface World {
  design: Design;
  runs: readonly Run[];
}

const startOf = (design: Design): World => ({ design, runs: INITIAL_RUNS });

const NEW_RUN = 9000;

function withProofs({ design, runs }: World): World {
  if (isClosed(design)) return { design, runs };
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
  return { design, runs: [...runs, proving] };
}

const approved = (run: Run): Run => (run.pr ? { ...run, pr: { ...run.pr, review: 'approved' } } : run);

function act(world: World, next: Action): World {
  const { design, runs } = world;
  switch (next.do) {
    case 'write': {
      const text = writeSection(textOf(design), next.section, next.body);
      const version = { text, author: 'Manager', reason: '', at: AT, ...(next.small ? { small: true as const } : {}) };
      return { runs, design: writeDesign(design, version) };
    }
    case 'approve':
      return { runs, design: approveDesign(design, currentVersion(design), AT) };
    case 'accept':
      return { design, runs: runs.map(approved) };
    case 'prove':
      return withProofs(world);
    case 'move':
      return { runs, design: moveDesign(design, next.status, next.text, { at: AT, runs }) };
  }
}

const anyWorld = fc
  .tuple(fc.constantFrom(...INITIAL_DESIGNS), fc.array(action, { maxLength: 12 }))
  .map(([design, actions]) => actions.reduce(act, startOf(design)));
const anyDesign = anyWorld.map(({ design }) => design);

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
    fc.property(anyWorld, action, (before, next) => {
      const [from, to] = [before.design.status, act(before, next).design.status];
      if (to !== from) expect(ALLOWED).toContain(`${from}>${to}`);
    }),
  );
});

it('can take every named step', () => {
  const seen = new Set<string>();
  const steps: Action[] = [
    { do: 'write', section: 'Goal', body: '- A new line', small: false },
    { do: 'write', section: 'Done when', body: '- A new line', small: false },
    { do: 'approve' },
    { do: 'prove' },
    { do: 'accept' },
  ];
  for (const design of INITIAL_DESIGNS) {
    for (const status of designStatuses) {
      const ready = steps.reduce(act, startOf(design));
      const after = act(ready, { do: 'move', status, text: 'Because' }).design;
      if (after.status !== design.status) seen.add(`${design.status}>${after.status}`);
    }
  }
  expect([...seen].sort()).toEqual([...ALLOWED].sort());
});

it('never changes anything in a closed design until it is reopened', () => {
  fc.assert(
    fc.property(fc.constantFrom(...INITIAL_DESIGNS.filter(isClosed)), fc.array(action, { maxLength: 8 }), (closed, actions) => {
      const staying = actions.filter((next) => next.do !== 'move' || next.status !== reopenStatus(closed));
      expect(staying.reduce(act, startOf(closed)).design).toEqual(closed);
    }),
  );
});

it('is implemented only with an accepted proof of every criterion and a word on what differs', () => {
  fc.assert(
    fc.property(fc.constantFrom(...INITIAL_DESIGNS), fc.array(action, { maxLength: 12 }), (seed, actions) => {
      const { design, runs } = actions.reduce(act, startOf(seed));
      if (design.status !== 'implemented') return;
      const criteria = criteriaOf(textOf(design));
      expect(criteria.length).toBeGreaterThan(0);
      expect(criteria.filter((criterion) => proofOf(design, criterion, runs)?.state !== 'proven')).toEqual([]);
      expect(design.closing?.text.trim()).toBeTruthy();
    }),
  );
});

it('can go all the way to implemented without an approval', () => {
  fc.assert(
    fc.property(fc.constantFrom(...INITIAL_DESIGNS), (design) => {
      const written = writeSection(writeSection(textOf(design), 'Goal', 'A goal'), 'Done when', '- One');
      const versions = [{ text: written, author: 'You', reason: '', at: AT }];
      const open: Design = { ...design, status: 'design', storyId: null, approvals: [], versions };
      const started = act(startOf(open), { do: 'move', status: 'in_progress', text: '' });
      expect(started.design.status).toBe('in_progress');
      const proved = withProofs(started);
      expect(moveRefusal(proved.design, 'implemented', proved.runs)).toBe('1 point has no accepted proof.');
      const { design: done } = act(act(proved, { do: 'accept' }), { do: 'move', status: 'implemented', text: 'Nothing.' });
      expect([done.status, lastApproval(done)]).toEqual(['implemented', null]);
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
      const reopened = moveDesign(design, status, '', { at: AT, runs: [] });
      const opened = { at: AT, from: design.status, to: status, by: 'You', reason: 'Opened again' };
      expect(reopened).toEqual({ ...design, status, workedAt: AT, history: [...design.history, opened] });
      expect(isClosed(reopened)).toBe(false);
    }),
  );
});

it('has no proof for a point once its words changed', () => {
  fc.assert(
    fc.property(fc.constantFrom(...INITIAL_DESIGNS.filter((design) => !isClosed(design))), (design) => {
      const proved = withProofs(startOf(design));
      const criteria = criteriaOf(textOf(design)).map((criterion) => `${criterion}, always`);
      const text = writeSection(textOf(design), 'Done when', criteria.map((criterion) => `- ${criterion}`).join('\n'));
      const after = writeDesign(design, { text, author: 'Manager', reason: '', at: AT });
      expect(criteriaOf(textOf(after)).filter((criterion) => proofOf(after, criterion, proved.runs) !== null)).toEqual([]);
    }),
  );
});

it('waits for the user only while the design is open and has a goal and criteria', () => {
  fc.assert(
    fc.property(anyDesign, (design) => {
      if (waitsForYou(design)) expect(['design', 'in_progress']).toContain(design.status);
      for (const text of ['Only words', '## Goal\n\nA goal', '## Done when\n\n- One']) {
        const versions = [{ text, author: 'You', reason: '', at: AT }];
        expect(waitsForYou({ ...design, approvals: [], questions: [], versions })).toBe(false);
      }
    }),
  );
});

it('waits for the user and refuses the approval while a question is open', () => {
  fc.assert(
    fc.property(anyDesign, (design) => {
      if (openQuestions(design).length === 0) return;
      expect(waitsForYou(design)).toBe(true);
      expect(approveDesign(design, currentVersion(design), AT)).toEqual(design);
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

it('puts every design under exactly one status and one manager filter', () => {
  fc.assert(
    fc.property(anyDesign, fc.constantFrom('First', 'Second', null), (design, leader) => {
      expect(designStatuses.filter((status) => matchesDesign(design, leader, { ...EVERY_DESIGN, status }))).toEqual([design.status]);
      const managers = managerOptions(['First', null, 'Second', 'First']).filter(({ value }) =>
        matchesDesign(design, leader, { ...EVERY_DESIGN, manager: value }),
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
      expect(matchesDesign({ ...design, tags }, null, { ...EVERY_DESIGN, ...wanted })).toBe(
        fits(own.areas, wanted.areas) && fits(own.features, wanted.features),
      );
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
      if (areas.length === all.length) expect(INITIAL_DESIGNS.every((design) => matchesDesign(design, null, applied))).toBe(true);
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
