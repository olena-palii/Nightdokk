import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { derivedJournal, journalCounts, journalView, type JournalEntry, type JournalRun } from './runDecisions';
import { stageIds } from './types';
import { journalGaps } from '@/test/journalGaps';

const stage = fc.constantFrom(...stageIds);
const minute = fc.integer({ min: 0, max: 600 });
const text = fc.string({ minLength: 1, maxLength: 40 });

const run: fc.Arbitrary<JournalRun> = fc.record({
  id: fc.constant('run-1'),
  agent: fc.constantFrom('Nori', 'Fern', 'Orbit'),
  skippedStages: fc.uniqueArray(stage, { maxLength: 5 }),
  events: fc.array(fc.record({ atMin: minute, kind: fc.constantFrom('ask', 'reply', 'limit', 'pr', 'fail', 'cancel'), label: text }), {
    maxLength: 8,
  }),
  loops: fc.array(fc.record({ from: stage, to: stage, reason: text, atMin: minute }), { maxLength: 4 }),
  elapsedSec: fc.integer({ min: 0, max: 36_000 }),
  now: text,
  status: fc.constantFrom<JournalRun['status']>(
    { state: 'running' },
    { state: 'waiting_input', reason: 'question' },
    { state: 'waiting_input', reason: 'round_limit' },
  ),
});

const who = { name: 'Nori', role: 'Coordinator' } as const;
const journal: fc.Arbitrary<JournalEntry[]> = fc
  .array(fc.record({ atMin: minute, kind: fc.constantFrom('decision', 'blocker', 'action'), what: text }), { maxLength: 20 })
  .map((items) =>
    items.map(({ atMin, kind, what }, index) => {
      const base = { id: String(index), atMin, who, what, result: 'Done.', link: null };
      return kind === 'decision' ? { ...base, kind, why: 'Because.' } : { ...base, kind };
    }),
  );

describe('derivedJournal', () => {
  it('covers every question, failure and loop of the run, with a reason on every decision and no repeated id', () => {
    fc.assert(
      fc.property(run, (input) => {
        const entries = derivedJournal(input);
        expect(journalGaps(input, entries)).toEqual([]);
        expect(new Set(entries.map(({ id }) => id)).size).toBe(entries.length);
        for (const item of entries) {
          expect(item.who).toEqual({ name: input.agent, role: 'Coordinator' });
          if (item.kind === 'decision') expect(item.why.trim()).not.toBe('');
        }
      }),
    );
  });
});

describe('journalView', () => {
  it('never drops a decision or a blocker, hides actions until asked and reads newest first', () => {
    fc.assert(
      fc.property(journal, (entries) => {
        const counts = journalCounts(entries);
        const short = journalView(entries, false);
        const full = journalView(entries, true);
        expect(short).toHaveLength(counts.decision + counts.blocker);
        expect(short.some(({ kind }) => kind === 'action')).toBe(false);
        expect(full).toHaveLength(entries.length);
        expect(full.filter(({ kind }) => kind !== 'action')).toEqual(short);
        expect(full.every((item, index) => index === 0 || (full[index - 1]?.atMin ?? 0) >= item.atMin)).toBe(true);
      }),
    );
  });
});
