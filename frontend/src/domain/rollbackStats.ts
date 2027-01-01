import type { HistoryEntry } from './history';
import { ROLLBACK_PROJECT, type Rollback } from './rollback';
import { dayBefore, TODAY } from './today';

export const ENOUGH_CHANGES = 5;

export interface ChangeOutcome {
  entry: HistoryEntry;
  rollback: Rollback | null;
}

export interface PeriodRollbacks {
  merged: number;
  rolledBack: number;
  sharePct: number | null;
  daysUntil: number | null;
}

export interface ProfileRollbacks {
  profile: string;
  stays: number;
  rolledBack: number;
  sharePct: number | null;
}

const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

const share = (part: number, whole: number) => (whole < ENOUGH_CHANGES ? null : Math.round((100 * part) / whole));

export function changeOutcomes(entries: readonly HistoryEntry[], rollbacks: readonly Rollback[]): ChangeOutcome[] {
  const undoing = new Map(rollbacks.map((rollback) => [rollback.target, rollback]));
  return entries
    .filter((entry) => entry.projectId === ROLLBACK_PROJECT && entry.kind === 'merged')
    .map((entry) => {
      let out: Rollback | null = null;
      for (let next = undoing.get(entry.id); next; next = undoing.get(next.id)) out = out ? null : next;
      return { entry, rollback: out };
    });
}

export function mergedWithin(outcomes: readonly ChangeOutcome[], days: number, until: string = TODAY): ChangeOutcome[] {
  const after = dayBefore(days, until);
  return outcomes.filter(({ entry }) => entry.date > after && entry.date <= until);
}

export function periodRollbacks(outcomes: readonly ChangeOutcome[]): PeriodRollbacks {
  const waited = outcomes.flatMap(({ entry, rollback }) => (rollback ? [daysBetween(entry.date, rollback.date)] : []));
  return {
    merged: outcomes.length,
    rolledBack: waited.length,
    sharePct: share(waited.length, outcomes.length),
    daysUntil: waited.length === 0 ? null : Math.round(waited.reduce((sum, days) => sum + days, 0) / waited.length),
  };
}

export function profileRollbacks(outcomes: readonly ChangeOutcome[]): ProfileRollbacks[] {
  const profiles = [...new Set(outcomes.flatMap(({ entry }) => entry.profile ?? []))];
  return profiles
    .map((profile) => {
      const own = outcomes.filter(({ entry }) => entry.profile === profile);
      const rolledBack = own.filter(({ rollback }) => rollback !== null).length;
      return { profile, stays: own.length - rolledBack, rolledBack, sharePct: share(rolledBack, own.length) };
    })
    .sort((a, b) => b.stays + b.rolledBack - (a.stays + a.rolledBack) || a.profile.localeCompare(b.profile));
}

export function latestRollbacks(
  outcomes: readonly ChangeOutcome[],
  rollbacks: readonly Rollback[],
): { entry: HistoryEntry; rollback: Rollback }[] {
  const takenOut = new Map(outcomes.flatMap(({ entry, rollback }) => (rollback ? [[rollback.id, entry] as const] : [])));
  return [...rollbacks]
    .reverse()
    .flatMap((rollback) => {
      const entry = takenOut.get(rollback.id);
      return entry ? [{ entry, rollback }] : [];
    })
    .sort((a, b) => `${b.rollback.date} ${b.rollback.time}`.localeCompare(`${a.rollback.date} ${a.rollback.time}`));
}
