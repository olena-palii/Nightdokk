import type { JournalEntry, JournalKind, JournalRun } from '@/domain/runDecisions';

export function journalGaps(run: JournalRun, entries: readonly JournalEntry[]): string[] {
  const has = (kind: JournalKind, atMin: number) => entries.some((entry) => entry.kind === kind && entry.atMin === atMin);
  const missing = (kind: JournalKind, atMin: number) => (has(kind, atMin) ? [] : [`no ${kind} at ${String(atMin)}m`]);
  return [
    ...run.events.filter(({ kind }) => kind === 'ask' || kind === 'fail').flatMap(({ atMin }) => missing('blocker', atMin)),
    ...run.loops.filter((loop) => !loop.byOwner).flatMap(({ atMin }) => missing('decision', atMin)),
  ];
}
