import { expect, it } from 'vitest';
import { definitionSignals, signalVerdict } from './definitionSignals';
import { INITIAL_ISSUES } from '@/mocks/mockData';
import type { Usage } from './usage';
import { summarizeUsage } from './usageMetrics';

const NAME = 'tidy-imports';
const percent = new Intl.NumberFormat(undefined, { style: 'percent' });

function rows(version: number, runs: number, each: Partial<Usage>): Usage[] {
  return Array.from({ length: runs }, (_, index) => ({
    name: NAME,
    runId: `v${String(version)}-${String(index)}`,
    version,
    day: '2026-03-19',
    tokens: 1_000,
    events: 3,
    errors: 0,
    reviewRejections: 0,
    issues: [],
    ...each,
  }));
}

const signalsOf = (usage: Usage[]) => definitionSignals(summarizeUsage(NAME, usage), usage);

it('says nothing stands out when two versions behave the same', () => {
  const signals = signalsOf([...rows(1, 6, {}), ...rows(2, 6, {})]);
  expect(signals).toEqual([]);
  expect(signalVerdict(signals).tone).toBe('note');
});

it('calls the latest version better when it is sent back less and costs the same', () => {
  const signals = signalsOf([...rows(1, 6, { reviewRejections: 2 }), ...rows(2, 6, {})]);
  expect(signals.map((signal) => signal.title)).toEqual(['v2 is sent back less often']);
  expect(signalVerdict(signals)).toEqual({ tone: 'good', text: 'The latest version is doing better. Nothing here needs you.' });
});

it('calls it a trade when the latest version is sent back less but costs more tokens', () => {
  const signals = signalsOf([...rows(1, 6, { reviewRejections: 2 }), ...rows(2, 6, { tokens: 1_500 })]);
  expect(signals.map((signal) => signal.tone)).toEqual(['good', 'bad']);
  expect(signalVerdict(signals).text).toBe('A trade: 1 better, 1 worse. Decide whether the gain is worth the cost.');
});

it('ignores a token change under ten percent', () => {
  expect(signalsOf([...rows(1, 6, {}), ...rows(2, 6, { tokens: 1_050 })])).toEqual([]);
});

it('follows the issue tag that its runs hit more often than the others', () => {
  const issues = INITIAL_ISSUES.slice(0, 1).map((issue) => ({ ...issue, tags: ['flaky'] }));
  const usage = [
    ...rows(1, 3, { issues }),
    ...rows(2, 3, {}),
    ...rows(1, 5, {}).map((row, index) => ({ ...row, name: 'reviewer', runId: `other-${String(index)}` })),
  ];
  expect(signalsOf(usage)).toContainEqual({
    tone: 'bad',
    title: 'Runs with tidy-imports hit flaky issues more often',
    detail: `${percent.format(0.5)} of its runs (3 of 6) against ${percent.format(0)} of the others.`,
    issueTag: 'flaky',
  });
});

it('warns that the latest version has too few runs to trust', () => {
  const signals = signalsOf([...rows(1, 6, {}), ...rows(2, 2, { errors: 1 })]);
  expect(signals.map((signal) => signal.title)).toEqual(['v2 makes more errors', 'Only 2 runs on v2']);
  expect(signalVerdict(signals).text).toBe('1 thing needs a look.');
});
