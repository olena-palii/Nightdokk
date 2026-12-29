import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { entryTokens, formatDay, groupByDay, runStartDays, summarize, type HistoryEntry } from './history';
import { TODAY } from './today';
import { PROJECT_HISTORY } from '@/mocks/historyData';

const [seed] = PROJECT_HISTORY;
if (!seed) throw new Error('No seed entry');

const contribution = fc.record({
  provider: fc.constantFrom('claude' as const, 'codex' as const, 'antigravity' as const),
  agent: fc.constantFrom('architect', 'coder', 'tester'),
  tokens: fc.nat(1_000_000),
});
const entry: fc.Arbitrary<HistoryEntry> = fc
  .record({
    date: fc.constantFrom('2026-11-30', '2026-12-01', '2026-12-13'),
    time: fc.constantFrom('00:00', '09:15', '17:40', '23:59'),
    runId: fc.constantFrom('run-1', 'run-2', 'run-3', 'run-4'),
    contributions: fc.array(contribution, { maxLength: 4 }),
  })
  .map((fields) => ({ ...seed, ...fields }));
const entries = fc.array(entry, { maxLength: 12 });
const total = (values: readonly number[]) => values.reduce((sum, value) => sum + value, 0);

describe('project history', () => {
  it('puts every entry in its own day once, newest first, with totals that add up', () => {
    fc.assert(
      fc.property(entries, (given) => {
        const days = groupByDay(given);
        const dates = days.map((day) => day.date);
        expect(dates).toEqual([...new Set(given.map((item) => item.date))].sort().reverse());
        expect(days.flatMap((day) => day.entries)).toHaveLength(given.length);
        expect(new Set(days.flatMap((day) => day.entries))).toEqual(new Set(given));
        for (const day of days) {
          expect(day.entries.every((item) => item.date === day.date)).toBe(true);
          const times = day.entries.map((item) => item.time);
          expect(times).toEqual([...times].sort().reverse());
          expect(day.tokens).toBe(total(day.entries.map(entryTokens)));
        }
      }),
    );
  });

  it('shares all tokens among the agents, largest first', () => {
    fc.assert(
      fc.property(entries, (given) => {
        const summary = summarize(given);
        const tokens = summary.agents.map((agent) => agent.tokens);
        expect(total(tokens)).toBe(summary.tokens);
        expect(summary.tokens).toBe(total(given.map(entryTokens)));
        expect(tokens).toEqual([...tokens].sort((a, b) => b - a));
        for (const { sharePct } of summary.agents) {
          expect(sharePct).toBeGreaterThanOrEqual(0);
          expect(sharePct).toBeLessThanOrEqual(100);
        }
        const shares = total(summary.agents.map((agent) => agent.sharePct));
        if (summary.tokens > 0) expect(Math.abs(shares - 100)).toBeLessThanOrEqual(summary.agents.length / 2);
        expect(summary.runs).toBeLessThanOrEqual(given.length);
        expect(summary.activeDays).toBeLessThanOrEqual(given.length);
      }),
    );
  });

  it('starts a run on the earliest day it appears, or today when it does not', () => {
    fc.assert(
      fc.property(entries, fc.constantFrom('run-1', 'run-2', 'run-9'), (given, runId) => {
        const [earliest] = given
          .filter((item) => item.runId === runId)
          .map((item) => item.date)
          .sort();
        expect(runStartDays(given)(runId)).toBe(earliest ?? TODAY);
      }),
    );
  });

  it('writes a date with the day number and year it was given', () => {
    fc.assert(
      fc.property(
        fc.date({ min: new Date('1970-01-01T00:00:00Z'), max: new Date('2200-12-31T00:00:00Z'), noInvalidDate: true }),
        (date) => {
          const [, number, , year] = formatDay(date.toISOString().slice(0, 10)).split(' ');
          expect([Number(number), Number(year)]).toEqual([date.getUTCDate(), date.getUTCFullYear()]);
        },
      ),
    );
  });
});
