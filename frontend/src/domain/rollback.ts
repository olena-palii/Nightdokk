import { formatDay, groupByDay, type HistoryEntry, type RollbackBlocker } from './history';
import { TODAY } from './today';

export const ROLLBACK_PROJECT = 'nightdokk';

export interface Rollback {
  id: string;
  projectId: string;
  date: string;
  time: string;
  target: string;
  by: string;
  reason: string;
}

export type HistoryRow = { id: string; date: string; time: string; rolledBack: Rollback | null; offered: boolean } & (
  { kind: 'change'; entry: HistoryEntry } | { kind: 'rollback'; rollback: Rollback; title: string }
);

export interface TimelineDay {
  date: string;
  tokens: number;
  rows: readonly HistoryRow[];
}

const moment = ({ date, time }: { date: string; time: string }) => `${date} ${time}`;

function rollbackTitle(rollback: Rollback, all: readonly Rollback[], entries: readonly HistoryEntry[]): string {
  let target = rollback.target;
  let takesOut = true;
  for (let earlier = all.find((item) => item.id === target); earlier; earlier = all.find((item) => item.id === target)) {
    target = earlier.target;
    takesOut = !takesOut;
  }
  const title = entries.find((entry) => entry.id === target)?.title ?? target;
  return takesOut ? `Rollback of “${title}”` : `“${title}” brought back`;
}

export function standingOf(id: string, rollbacks: readonly Rollback[]): { out: boolean; lastId: string } {
  let lastId = id;
  let out = false;
  for (let next = rollbacks.find((item) => item.target === lastId); next; next = rollbacks.find((item) => item.target === lastId)) {
    lastId = next.id;
    out = !out;
  }
  return { out, lastId };
}

export function timeline(entries: readonly HistoryEntry[], rollbacks: readonly Rollback[], since: string): TimelineDay[] {
  const undoing = new Map(rollbacks.map((rollback) => [rollback.target, rollback]));
  const rows: HistoryRow[] = [
    ...[...rollbacks].reverse().map((rollback): HistoryRow => {
      const rolledBack = undoing.get(rollback.id) ?? null;
      const { id, date, time } = rollback;
      const title = rollbackTitle(rollback, rollbacks, entries);
      const offered = rolledBack === null && moment(rollback) >= since;
      return { kind: 'rollback', id, date, time, rollback, title, rolledBack, offered };
    }),
    ...entries.map((entry): HistoryRow => {
      const rolledBack = undoing.get(entry.id) ?? null;
      const { id, date, time, kind, projectId } = entry;
      const recent = kind === 'merged' && projectId === ROLLBACK_PROJECT && moment(entry) >= since;
      return { kind: 'change', id, date, time, entry, rolledBack, offered: recent && rolledBack === null };
    }),
  ];
  const tokens = new Map(groupByDay(entries).map((day) => [day.date, day.tokens]));
  return [...new Set(rows.map((row) => row.date))]
    .sort((a, b) => b.localeCompare(a))
    .map((date) => ({
      date,
      tokens: tokens.get(date) ?? 0,
      rows: rows.filter((row) => row.date === date).sort((a, b) => b.time.localeCompare(a.time)),
    }));
}

export function blockerReason(blocker: RollbackBlocker): string {
  if (blocker.kind === 'database') return 'No rollback: it changed the database';
  return blocker.count === 1
    ? 'No rollback: 1 later change builds on it'
    : `No rollback: ${String(blocker.count)} later changes build on it`;
}

export function rolledBackNote({ date, time }: Rollback): string {
  const day = date === TODAY ? 'today' : `on ${formatDay(date)}`;
  return `Rolled back ${day} at ${time}`;
}

export function attribution({ by, reason }: Rollback): string {
  return reason === '' ? `Rolled back by ${by}` : `Rolled back by ${by}: “${reason}”`;
}

export function latestAttribution({ by, date, reason }: Rollback): string {
  const day = date === TODAY ? 'today' : formatDay(date).split(' ').slice(1, -1).join(' ');
  const told = by === 'you' ? `“${reason}”` : reason;
  return `Rolled back by ${by}, ${day}. ${reason === '' ? 'No reason given' : told}`;
}
