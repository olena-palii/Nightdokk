import fc from 'fast-check';
import { expect, it } from 'vitest';
import type { ListedRun } from './orchestratorRuns';
import { tabTitle, waitingItems } from './waitingItems';

const question = fc.record({ session_id: fc.uuid(), id: fc.nat(), prompt: fc.string() });
const approval = fc.record({ session_id: fc.uuid() });
const run = fc
  .record({
    id: fc.uuid(),
    title: fc.string(),
    question: fc.option(question, { nil: null }),
    approval: fc.option(approval, { nil: null }),
  })
  .map((fields) => fields as ListedRun);
const session = fc.record({ id: fc.uuid(), title: fc.string(), question });

it('counts each question and approval once, and nothing else', () => {
  fc.assert(
    fc.property(fc.array(run), fc.array(session), (runs, sessions) => {
      const items = waitingItems(runs, sessions);
      const waitingRuns = runs.filter((item) => item.question !== null || item.approval !== null);
      expect(items).toHaveLength(waitingRuns.length + sessions.length);
      expect(items.every(({ address }) => /^#\/(run|session)\//.test(address))).toBe(true);
    }),
  );
});

it('gives a new attempt or a new question a key of its own', () => {
  fc.assert(
    fc.property(run, question, question, (item, first, second) => {
      fc.pre(first.id !== second.id || first.session_id !== second.session_id);
      const keyOf = (fields: Partial<ListedRun>) => waitingItems([{ ...item, ...fields }], [])[0]?.key;
      expect(keyOf({ question: first })).not.toBe(keyOf({ question: second }));
      expect(keyOf({ question: null, approval: first })).not.toBe(keyOf({ question: first }));
    }),
  );
});

it('shows a number in the title only when something waits', () => {
  fc.assert(
    fc.property(fc.nat(), (waiting) => {
      expect(tabTitle(waiting)).toBe(waiting === 0 ? 'Nightdokk' : `(${String(waiting)}) Nightdokk`);
    }),
  );
});
