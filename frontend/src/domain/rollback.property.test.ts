import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { HistoryEntry, HistoryKind } from './history';
import { timeline, type Rollback } from './rollback';

const SINCE = '2026-12-13 07:00';

const date = fc.constantFrom('2026-12-12', '2026-12-13');
const time = fc.constantFrom('06:00', '07:00', '09:15', '23:59');
const projectId = fc.constantFrom('nightdokk', 'orbit-audio');
const kind = fc.constantFrom<HistoryKind>('merged', 'ready', 'started', 'failed');

const entries: fc.Arbitrary<HistoryEntry[]> = fc.array(fc.record({ date, time, projectId, kind }), { maxLength: 6 }).map((list) =>
  list.map((fields, index) => ({
    ...fields,
    id: `h-${String(index)}`,
    title: `Change ${String(index)}`,
    runId: 'run-1',
    contributions: [],
  })),
);

function rolledBackInTurn(given: readonly HistoryEntry[], picks: readonly number[], older: number): Rollback[] {
  const open = given.map(({ id, projectId: project }) => ({ id, project }));
  const made: Rollback[] = [];
  for (const pick of picks) {
    const [target] = open.splice(pick % Math.max(open.length, 1), 1);
    if (!target) break;
    const id = `r-${String(made.length)}`;
    made.push({
      id,
      projectId: target.project,
      date: made.length < older ? '2026-12-12' : '2026-12-13',
      time: '23:59',
      target: target.id,
      by: 'you',
      reason: '',
    });
    open.push({ id, project: target.project });
  }
  return made;
}

const history = fc
  .tuple(entries, fc.array(fc.nat(20), { maxLength: 8 }), fc.nat(8))
  .map(([given, picks, older]) => ({ given, rollbacks: rolledBackInTurn(given, picks, older) }));

describe('timeline with rollbacks', () => {
  it('shows every change and rollback once, and offers no button to what was rolled back', () => {
    fc.assert(
      fc.property(history, ({ given, rollbacks }) => {
        const rows = timeline(given, rollbacks, SINCE).flatMap((day) => day.rows);
        expect(rows.map((row) => row.id).sort()).toEqual([...given, ...rollbacks].map((item) => item.id).sort());
        const targets = new Set(rollbacks.map((rollback) => rollback.target));
        for (const row of rows) {
          expect(row.rolledBack !== null).toBe(targets.has(row.id));
          const may =
            `${row.date} ${row.time}` >= SINCE &&
            (row.kind === 'rollback' || (row.entry.kind === 'merged' && row.entry.projectId === 'nightdokk'));
          expect(row.offered).toBe(may && !targets.has(row.id));
        }
      }),
    );
  });

  it('keeps days and the rows of a day newest first, the later rollback above the earlier one', () => {
    fc.assert(
      fc.property(history, ({ given, rollbacks }) => {
        const days = timeline(given, rollbacks, SINCE);
        expect(days.map((day) => day.date)).toEqual(
          days
            .map((day) => day.date)
            .sort()
            .reverse(),
        );
        for (const day of days) {
          expect(day.rows.map((row) => row.time)).toEqual(
            day.rows
              .map((row) => row.time)
              .sort()
              .reverse(),
          );
        }
        const shown = days.flatMap((day) => day.rows).filter((row) => row.kind === 'rollback');
        expect(shown.map((row) => row.id)).toEqual(rollbacks.map((rollback) => rollback.id).reverse());
      }),
    );
  });
});
