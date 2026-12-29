import fc from 'fast-check';
import { expect, it } from 'vitest';
import { INITIAL_RUNS } from '@/mocks/mockData';
import { changeSizes, heatKey, issueHeat, issuesByProfile, lineChanges, sizeVsIssues, TOP_TAGS } from './reviewReports';
import type { Run } from './types';

const [seed] = INITIAL_RUNS;
if (!seed) throw new Error('No seed run');

const file = fc.record({ path: fc.constant('a.ts'), added: fc.nat(500), removed: fc.nat(500), uncommitted: fc.boolean() });
const finding = fc.record({
  id: fc.uuid(),
  priority: fc.constant('P1' as const),
  title: fc.constant('Issue'),
  location: fc.constant('a.ts:1'),
  status: fc.constantFrom('open' as const, 'fixed' as const, 'dismissed' as const),
  foundBy: fc.option(fc.constantFrom('reviewer', 'security-audit')),
  tags: fc.array(fc.constantFrom('a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l', 'm'), { maxLength: 5 }),
});
const run: fc.Arbitrary<Run> = fc
  .record({
    id: fc.uuid(),
    profile: fc.constantFrom('builder', 'reviewer', 'fixer'),
    updatedMinAgo: fc.nat(20_000),
    pr: fc.option(fc.constant(seed.pr)),
    files: fc.array(file, { maxLength: 4 }),
    findings: fc.array(finding, { maxLength: 6 }),
  })
  .map((fields) => ({ ...seed, ...fields }));
const runs = fc.uniqueArray(run, { selector: (item) => item.id, maxLength: 12 });
const agentFindings = (list: readonly Run[]) => list.flatMap((item) => item.findings).filter((issue) => issue.foundBy !== null);
const sum = (values: Iterable<number>) => [...values].reduce((total, value) => total + value, 0);

it('keeps only the changed runs with a pull request, oldest first, with their line totals', () => {
  fc.assert(
    fc.property(runs, (list) => {
      const sizes = changeSizes(list);
      const sources = sizes.map((size) => list.find((item) => item.id === size.runId));
      expect(new Set(sizes.map((size) => size.runId)).size).toBe(sizes.length);
      expect(sizes).toHaveLength(list.filter((item) => item.pr && item.files.length > 0).length);
      for (const [index, size] of sizes.entries()) {
        const source = sources[index];
        expect(source).toBeDefined();
        if (!source) continue;
        expect({ added: size.added, removed: size.removed }).toEqual(lineChanges(source));
        expect(size.added + size.removed).toBe(sum(source.files.map((item) => item.added + item.removed)));
        expect(source.updatedMinAgo).toBeLessThanOrEqual(sources[index - 1]?.updatedMinAgo ?? Infinity);
      }
    }),
  );
});

it('accounts for every agent issue exactly once across profiles', () => {
  fc.assert(
    fc.property(runs, (list) => {
      const profiles = issuesByProfile(list);
      const names = profiles.map((item) => item.profile);
      expect(new Set(names).size).toBe(names.length);
      expect(new Set(names)).toEqual(new Set(list.map((item) => item.profile)));
      expect(sum(profiles.map((item) => item.logged))).toBe(agentFindings(list).length);
      for (const [index, item] of profiles.entries()) {
        expect(item.useful + item.notUseful + item.undecided).toBe(item.logged);
        expect(item.undecided).toBeGreaterThanOrEqual(0);
        expect(item.usefulShare === null).toBe(item.useful + item.notUseful === 0);
        expect(item.usefulShare ?? 0).toBeGreaterThanOrEqual(0);
        expect(item.usefulShare ?? 0).toBeLessThanOrEqual(1);
        expect(item.useful).toBeLessThanOrEqual(profiles[index - 1]?.useful ?? Infinity);
      }
    }),
  );
});

it('shows the most frequent tags in a heat map whose rows, columns and total add up', () => {
  fc.assert(
    fc.property(runs, (list) => {
      const heat = issueHeat(list);
      const count = (tag: string) => heat.tagTotals.get(tag) ?? 0;
      expect(heat.tags).toHaveLength(Math.min(TOP_TAGS, heat.allTags));
      const hidden = [...heat.tagTotals.keys()].filter((tag) => !heat.tags.includes(tag));
      for (const [index, tag] of heat.tags.entries()) {
        expect(sum(heat.profiles.map((profile) => heat.cells.get(heatKey(profile, tag)) ?? 0))).toBe(count(tag));
        expect(count(tag)).toBeLessThanOrEqual(index > 0 ? count(heat.tags[index - 1] ?? '') : Infinity);
        for (const other of hidden) expect(count(tag)).toBeGreaterThanOrEqual(count(other));
      }
      expect(heat.total).toBe(sum(heat.tags.map(count)));
      expect(heat.total).toBe(sum(heat.profileTotals.values()));
      expect(heat.peak).toBe(Math.max(0, ...heat.cells.values()));
    }),
  );
});

it('splits changes into a smaller and a larger half around the median size', () => {
  fc.assert(
    fc.property(runs, (list) => {
      const sizes = changeSizes(list);
      const result = sizeVsIssues(sizes);
      expect(result === null).toBe(sizes.length < 2);
      if (!result) return;
      const { smaller, larger, medianLines } = result;
      expect(smaller.runs + larger.runs).toBe(sizes.length);
      expect(larger.runs - smaller.runs).toBe(sizes.length % 2);
      const lines = sizes.map((size) => size.added + size.removed);
      expect(lines.filter((value) => value <= medianLines).length).toBeGreaterThanOrEqual(smaller.runs);
      expect(lines.filter((value) => value >= medianLines).length).toBeGreaterThanOrEqual(larger.runs);
      expect(smaller.issuesPerRun * smaller.runs + larger.issuesPerRun * larger.runs).toBeCloseTo(sum(sizes.map((size) => size.issues)));
    }),
  );
});
