import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { definitionSignals, signalVerdict, type DefinitionSignal, type SignalTone } from './definitionSignals';
import type { Usage } from './usage';
import { summarizeUsage } from './usageMetrics';
import { INITIAL_ISSUES } from '@/mocks/mockData';

const NAME = 'implementer';
const [seed] = INITIAL_ISSUES;
const issues = fc.subarray(['flaky', 'scope', 'tests']).map((tags) => (seed && tags.length > 0 ? [{ ...seed, tags: [...tags] }] : []));
const row = fc.record({
  name: fc.constantFrom(NAME, 'reviewer'),
  day: fc.constant('2026-12-01'),
  version: fc.integer({ min: 1, max: 4 }),
  tokens: fc.nat(1_000_000),
  events: fc.nat(200),
  errors: fc.nat(10),
  reviewRejections: fc.nat(5),
  issues,
});
const usage: fc.Arbitrary<Usage[]> = fc
  .array(row, { maxLength: 30 })
  .map((rows) => rows.map((item, index) => ({ ...item, runId: `run-${String(index)}` })));
const definitionOf = (rows: readonly Usage[]) =>
  summarizeUsage(
    NAME,
    rows.filter((item) => item.name === NAME),
  );
const tone = fc.constantFrom<SignalTone>('good', 'bad', 'note');
const signals: fc.Arbitrary<DefinitionSignal[]> = fc.array(fc.record({ tone, title: fc.string(), detail: fc.string() }));

describe('definition signals', () => {
  it('never prints a broken number and follows at most one issue tag that the runs really carry', () => {
    fc.assert(
      fc.property(usage, (rows) => {
        const result = definitionSignals(definitionOf(rows), rows);
        for (const { title, detail } of result) expect(`${title} ${detail}`).not.toMatch(/NaN|Infinity|undefined|∞/);
        const tagged = result.filter((signal) => signal.issueTag !== undefined);
        expect(tagged.length).toBeLessThanOrEqual(1);
        for (const signal of tagged) {
          expect(signal.tone).toBe('bad');
          expect(rows.flatMap((item) => (item.name === NAME ? item.issues.flatMap((issue) => issue.tags) : []))).toContain(signal.issueTag);
        }
      }),
    );
  });

  it('finds no version difference between two versions that ran the same way', () => {
    fc.assert(
      fc.property(fc.array(row, { minLength: 1, maxLength: 8 }), (rows) => {
        const twice = [1, 2].flatMap((version) =>
          rows.map((item, index) => ({ ...item, name: NAME, version, issues: [], runId: `run-${String(version)}-${String(index)}` })),
        );
        const tones = definitionSignals(definitionOf(twice), twice).map((signal) => signal.tone);
        expect(tones.filter((found) => found !== 'note')).toEqual([]);
      }),
    );
  });

  it('gives a good or bad verdict only when every signal that counts points that way', () => {
    fc.assert(
      fc.property(signals, (given) => {
        const tones = given.map((signal) => signal.tone);
        const expected = tones.includes('good') === tones.includes('bad') ? 'note' : tones.includes('good') ? 'good' : 'bad';
        expect(signalVerdict(given).tone).toBe(expected);
        expect(signalVerdict([...given].reverse())).toEqual(signalVerdict(given));
      }),
    );
  });

  it('never writes of 1 runs', () => {
    fc.assert(
      fc.property(usage, (rows) => {
        for (const signal of definitionSignals(definitionOf(rows), rows))
          expect(`${signal.title} ${signal.detail}`).not.toMatch(/\b1 runs\b/);
      }),
    );
  });
});
