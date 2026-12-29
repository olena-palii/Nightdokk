import fc from 'fast-check';
import { expect, it } from 'vitest';
import { diffCounts, lineDiff } from './lineDiff';
import { changePlan, planText, planVersions, type PlanChange, type PlanContent, type RunPlan } from './runPlan';

const items = fc.array(fc.constantFrom('read the file', 'write the test', 'fix the total', 'check the layout'), { maxLength: 4 });
const content: fc.Arbitrary<PlanContent> = fc.record({ todo: items, doneWhen: items, outOfScope: items });
const change: fc.Arbitrary<PlanChange> = fc.record({
  todo: items,
  doneWhen: items,
  outOfScope: items,
  by: fc.constantFrom('coordinator', 'owner'),
  minutesAgo: fc.nat(500),
  reason: fc.constantFrom('The reviewer finding is out of scope', 'The owner chose option B'),
});
const first = fc.record({ todo: items, doneWhen: items, outOfScope: items, minutesAgo: fc.nat(500) });

it('keeps every earlier version as it was when the plan changes', () => {
  fc.assert(
    fc.property(first, fc.array(change, { maxLength: 6 }), (start, changes) => {
      let plan: RunPlan = { first: start, changes: [], answers: [] };
      for (const next of changes) {
        const before = planVersions(plan);
        plan = changePlan(plan, next);
        const after = planVersions(plan);
        expect(after.slice(0, -1)).toEqual(before);
        expect(after.at(-1)).toMatchObject({ number: before.length + 1, change: { by: next.by, reason: next.reason } });
      }
      const versions = planVersions(plan);
      expect(versions.map((version) => version.number)).toEqual(versions.map((_, index) => index + 1));
      expect(versions[0]).toMatchObject({ ...start, change: null });
    }),
  );
});

it('refuses a change without a reason', () => {
  fc.assert(
    fc.property(first, change, fc.constantFrom('', ' ', '\n'), (start, next, reason) => {
      expect(() => changePlan({ first: start, changes: [], answers: [] }, { ...next, reason })).toThrow('reason');
    }),
  );
});

it('writes a plan as text that differs only where the plan differs', () => {
  fc.assert(
    fc.property(content, content, (before, after) => {
      const { added, removed } = diffCounts(lineDiff(planText(before), planText(after)));
      const same = JSON.stringify(before) === JSON.stringify(after);
      expect(added + removed === 0).toBe(same);
    }),
  );
});
