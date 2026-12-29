import type { PlanWave, Wave } from './planWaves';
import type { Proof } from './proofs';

export type LogKind = 'decision' | 'yours' | 'blocker' | 'proof' | 'event';

export interface LogEntry {
  id: string;
  day: string;
  time: string;
  by: string;
  kind: LogKind;
  what: string;
  result: string;
}

interface RegularWork {
  work: string;
  when: string;
  lastDone: string;
}

export interface DoneCriterion {
  text: string;
  done?: true;
  proofId?: string;
}

export interface Manager {
  id: string;
  name: string;
  emoji: string;
  projectId: string | null;
  boardId: string | null;
  goal: string;
  criteria: readonly DoneCriterion[];
  outOfScope: readonly string[];
  waves: readonly Wave[];
  regularWork: readonly RegularWork[];
  log: readonly LogEntry[];
  proofs: readonly Proof[];
  archivedOn?: string;
}

export function currentWave(waves: readonly PlanWave[]): PlanWave | null {
  return waves.find((wave) => wave.rows.some((row) => row.state !== 'done')) ?? null;
}

export type ManagerState = 'needs_you' | 'failed' | 'working' | 'waiting';

export function managerState(waves: readonly PlanWave[]): ManagerState {
  const states = new Set(waves.flatMap((wave) => wave.rows.map((row) => row.state)));
  if (states.has('needs_you') || states.has('review_ready')) return 'needs_you';
  if (states.has('failed')) return 'failed';
  return states.has('working') ? 'working' : 'waiting';
}

export function criterionDone(criterion: DoneCriterion, proofs: readonly Proof[]): boolean {
  return criterion.done === true || proofs.some((proof) => proof.id === criterion.proofId && proof.state === 'proven');
}

const PROOF_ORDER: Record<Proof['state'], number> = { review: 0, missing: 1, proven: 2 };

export function reviewFirst(proofs: readonly Proof[]): Proof[] {
  return [...proofs].sort((a, b) => PROOF_ORDER[a.state] - PROOF_ORDER[b.state]);
}

export function logByDay(log: readonly LogEntry[]): { day: string; entries: LogEntry[] }[] {
  const newestFirst = [...log].sort((a, b) => `${b.day} ${b.time}`.localeCompare(`${a.day} ${a.time}`));
  const days = [...new Set(newestFirst.map((entry) => entry.day))];
  return days.map((day) => ({ day, entries: newestFirst.filter((entry) => entry.day === day) }));
}

export function nameProblem(name: string, others: readonly string[]): string | null {
  const wanted = name.trim().toLowerCase();
  if (!wanted) return 'A manager needs a name.';
  return others.some((other) => other.trim().toLowerCase() === wanted) ? 'Another manager has this name.' : null;
}
