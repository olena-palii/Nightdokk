import type { MissingCommit } from './updates';

export interface LastUpdate {
  finished_at: string | null;
  count: number;
  commits: readonly MissingCommit[];
}

export interface Installation {
  phase: 'none' | 'preparing' | 'switching' | 'stuck' | 'done' | 'already_running' | 'failed';
  step: string | null;
  short_commit: string | null;
  problem: string | null;
  blocked: string | null;
  running_commit: string | null;
  start_again: boolean;
  run: string | null;
  image_command: string | null;
  never_updated: boolean;
  last_update: LastUpdate | null;
}

export interface Press {
  runBefore: string | null;
  problem: string | null;
  proven: boolean;
  answered: boolean;
}

export interface Reading {
  last: Installation | null;
  outdated: boolean;
  problem: string | null;
  silentSince: number | null;
  press: Press | null;
}

export type InstallationView =
  | { status: 'loading'; before: Installation | null }
  | { status: 'ready'; value: Installation }
  | { status: 'restarting'; since: number; before: Installation | null }
  | { status: 'unavailable'; reason: string };

export const NOTHING_READ: Reading = { last: null, outdated: false, problem: null, silentSince: null, press: null };

const LONG_SILENCE_MS = 5 * 60_000;

export const isUnderWay = ({ phase }: Installation) => phase === 'preparing' || phase === 'switching';

function afterProof(press: Press | null, last: Installation): Press | null {
  if (press?.answered) return null;
  if (press === null || !(isUnderWay(last) || ![null, press.runBefore].includes(last.run))) return press;
  return press.problem === null ? { ...press, proven: true } : null;
}

export const afterAnswer = ({ press }: Reading, last: Installation): Reading => ({
  last,
  outdated: false,
  problem: null,
  silentSince: null,
  press: afterProof(press, last),
});

export const afterRefusal = (reading: Reading, problem: string): Reading => ({ ...reading, problem, silentSince: null });

export const afterSilence = (reading: Reading, problem: string, now: number): Reading => ({
  ...reading,
  problem,
  silentSince: reading.silentSince ?? now,
});

export const afterLeaving = ({ last, press }: Reading): Reading => ({
  ...NOTHING_READ,
  last: last && isUnderWay(last) ? last : null,
  press,
});

export const afterPress = (reading: Reading): Reading => ({
  ...reading,
  press: { runBefore: reading.last?.run ?? null, problem: null, proven: false, answered: false },
});

export function afterPressAnswer(reading: Reading, problem: string | null): Reading {
  if (reading.press === null || reading.press.proven) return { ...reading, press: null };
  const press = { ...reading.press, problem, answered: problem === null };
  return { ...NOTHING_READ, last: reading.last, outdated: true, press };
}

export const isStarting = ({ press }: Reading) => press !== null && press.problem === null && !press.proven;

export function viewOf({ last, outdated, problem, silentSince, press }: Reading): InstallationView {
  if (problem === null) return last && !outdated ? { status: 'ready', value: last } : { status: 'loading', before: last };
  const hasBegun = press?.answered === true || (last !== null && isUnderWay(last));
  if (hasBegun && silentSince !== null) return { status: 'restarting', since: silentSince, before: last };
  return { status: 'unavailable', reason: problem };
}

export const goesOn = (view: InstallationView) => view.status === 'restarting' || (view.status === 'ready' && isUnderWay(view.value));

export function installationStep(view: InstallationView): string {
  if (view.status === 'restarting') return 'Nightdokk is restarting';
  if (view.status !== 'ready' || !isUnderWay(view.value)) return 'Starting';
  const { phase, step, short_commit: commit } = view.value;
  if (phase === 'switching') return `Switching to version ${commit ?? ''}`.trim();
  return step === null ? 'Starting' : step.charAt(0).toUpperCase() + step.slice(1);
}

export function canStart(view: InstallationView): boolean {
  return view.status === 'ready' && view.value.blocked === null && !goesOn(view);
}

export function needsReload(firstCommit: string | null, installation: Installation): boolean {
  const { running_commit: running } = installation;
  return firstCommit !== null && running !== null && running !== firstCommit && !isUnderWay(installation);
}

export const isSilentForLong = (since: number, now: number) => now - since >= LONG_SILENCE_MS;
