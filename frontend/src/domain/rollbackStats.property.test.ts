import fc from 'fast-check';
import { expect, it } from 'vitest';
import type { HistoryEntry } from './history';
import type { Rollback } from './rollback';
import { changeOutcomes, periodRollbacks, profileRollbacks } from './rollbackStats';

const entry = (index: number, profile: string): HistoryEntry => ({
  id: `h${String(index)}`,
  projectId: 'nightdokk',
  date: '2026-12-01',
  time: '10:00',
  kind: 'merged',
  title: 'x',
  runId: 'x',
  profile,
  contributions: [],
});

const presses = fc.array(fc.nat(30), { maxLength: 30 });

it('keeps the totals right after any order of rollbacks and bringing back', () => {
  fc.assert(
    fc.property(fc.array(fc.constantFrom('Standard', 'Low cost'), { minLength: 1, maxLength: 12 }), presses, (profiles, picks) => {
      const entries = profiles.map((profile, index) => entry(index, profile));
      const rollbacks: Rollback[] = [];
      const latest = entries.map((item) => item.id);
      const times = entries.map(() => 0);
      for (const pick of picks) {
        const index = pick % entries.length;
        const id = `r${String(rollbacks.length)}`;
        rollbacks.push({
          id,
          projectId: 'nightdokk',
          date: '2026-12-02',
          time: '10:00',
          target: latest[index] ?? '',
          by: 'you',
          reason: '',
        });
        latest[index] = id;
        times[index] = (times[index] ?? 0) + 1;
      }
      const outcomes = changeOutcomes(entries, rollbacks);
      const out = times.filter((count) => count % 2 === 1).length;
      expect(periodRollbacks(outcomes).rolledBack).toBe(out);
      const rows = profileRollbacks(outcomes);
      expect(rows.reduce((sum, row) => sum + row.rolledBack, 0)).toBe(out);
      expect(rows.reduce((sum, row) => sum + row.stays + row.rolledBack, 0)).toBe(entries.length);
    }),
  );
});
