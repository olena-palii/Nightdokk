import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { IssueRecord } from './types';
import type { Usage } from './usage';
import { issueAssociations, rateDifference, strongestAssociation, summarizeUsage, uniqueRuns, usageMetrics } from './usageMetrics';

const issue = fc.array(fc.constantFrom('concurrency', 'performance', 'security'), { maxLength: 3 }).map((tags): IssueRecord => ({
  source: 'agent',
  id: 'issue',
  key: 'AI-1',
  projectId: 'nightdokk',
  runId: null,
  title: 'Issue',
  severity: 'P2',
  tags,
  date: '2026-12-01',
  time: '12:00',
  state: 'open',
  taskIds: [],
}));
const row: fc.Arbitrary<Usage> = fc.record({
  runId: fc.constantFrom('run-1', 'run-2', 'run-3', 'run-4'),
  day: fc.constant('2026-12-01'),
  name: fc.constant('coder'),
  version: fc.integer({ min: 1, max: 4 }),
  tokens: fc.nat(100_000),
  events: fc.nat(100),
  errors: fc.nat(10),
  reviewRejections: fc.nat(5),
  issues: fc.array(issue, { maxLength: 3 }),
});
const rows = fc.array(row, { maxLength: 15 });
const ids = fc.subarray(['run-1', 'run-2', 'run-3', 'run-4']).map((list) => new Set(list));
const total = (values: number[]) => values.reduce((sum, value) => sum + value, 0);

describe('usage metrics', () => {
  it('keeps exactly one of the given rows for each run', () => {
    fc.assert(
      fc.property(rows, (input) => {
        const result = uniqueRuns(input);
        expect(result.map((item) => item.runId)).toEqual([...new Set(input.map((item) => item.runId))]);
        for (const item of result) expect(input).toContain(item);
        expect(uniqueRuns(result)).toEqual(result);
      }),
    );
  });

  it('splits the totals of a definition into versions, newest first, without losing anything', () => {
    fc.assert(
      fc.property(rows, (input) => {
        const result = summarizeUsage('coder', input);
        const versions = result.versions.map((entry) => entry.version);
        expect(versions).toEqual([...new Set(input.map((item) => item.version))].sort((a, b) => b - a));
        for (const metric of usageMetrics) {
          expect(total(result.versions.map((entry) => entry.totals[metric]))).toBe(result.totals[metric]);
          expect(result.totals[metric]).toBe(total(input.map((item) => item[metric])));
        }
        expect(result.totals.runs).toBe(new Set(input.map((item) => item.runId)).size);
        expect(total(result.versions.map((entry) => entry.totals.runs))).toBeGreaterThanOrEqual(result.totals.runs);
      }),
    );
  });

  it('compares two groups that together hold every run, with rates between 0 and 1', () => {
    fc.assert(
      fc.property(rows, ids, (input, included) => {
        const runs = uniqueRuns(input);
        for (const { included: first, excluded: second } of issueAssociations(runs, included)) {
          expect(first.runs + second.runs).toBe(runs.length);
          for (const cohort of [first, second]) {
            expect(cohort.runs).toBeGreaterThan(0);
            expect(cohort.affected).toBeLessThanOrEqual(cohort.runs);
            expect(cohort.rate).toBeGreaterThanOrEqual(0);
            expect(cohort.rate).toBeLessThanOrEqual(1);
          }
        }
      }),
    );
  });

  it('picks as strongest a listed association that no other one beats', () => {
    fc.assert(
      fc.property(rows, ids, (input, included) => {
        const associations = issueAssociations(uniqueRuns(input), included);
        const before = [...associations];
        const strongest = strongestAssociation(associations);
        const largest = Math.max(0, ...associations.map(rateDifference));
        expect(associations).toEqual(before);
        if (largest === 0) expect(strongest).toBeUndefined();
        else {
          expect(associations).toContain(strongest);
          expect(strongest && rateDifference(strongest)).toBe(largest);
        }
      }),
    );
  });
});
