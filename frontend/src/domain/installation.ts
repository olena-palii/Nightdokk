export interface Installation {
  phase: 'none' | 'preparing' | 'switching' | 'stuck' | 'done' | 'newest' | 'failed';
  step: string | null;
  short_commit: string | null;
  problem: string | null;
  blocked: string | null;
  running_commit: string | null;
  start_again: boolean;
  run: string | null;
}

export interface Reading {
  last: Installation | null;
  problem: string | null;
  silentSince: number | null;
}

export type InstallationView =
  | { status: 'loading' }
  | { status: 'ready'; value: Installation }
  | { status: 'restarting'; since: number }
  | { status: 'unavailable'; reason: string };

export const NOTHING_READ: Reading = { last: null, problem: null, silentSince: null };

const LONG_SILENCE_MS = 5 * 60_000;

export const isUnderWay = ({ phase }: Installation) => phase === 'preparing' || phase === 'switching';

export const afterAnswer = (last: Installation): Reading => ({ last, problem: null, silentSince: null });

export const afterRefusal = ({ last }: Reading, problem: string): Reading => ({ last, problem, silentSince: null });

export const afterSilence = ({ last, silentSince }: Reading, problem: string, now: number): Reading => ({
  last,
  problem,
  silentSince: silentSince ?? now,
});

export const untilNextRead = ({ last }: Reading): Reading => (last && isUnderWay(last) ? afterAnswer(last) : NOTHING_READ);

export function viewOf({ last, problem, silentSince }: Reading): InstallationView {
  if (problem === null) return last ? { status: 'ready', value: last } : { status: 'loading' };
  if (last && isUnderWay(last) && silentSince !== null) return { status: 'restarting', since: silentSince };
  return { status: 'unavailable', reason: problem };
}

export const goesOn = (view: InstallationView) => view.status === 'restarting' || (view.status === 'ready' && isUnderWay(view.value));

export const runOf = (view: InstallationView) => (view.status === 'ready' ? view.value.run : null);

export const provesRun = (view: InstallationView, runBefore: string | null) => goesOn(view) || ![null, runBefore].includes(runOf(view));

export function canStart(view: InstallationView): boolean {
  return view.status === 'ready' && view.value.blocked === null && !goesOn(view);
}

export function needsReload(firstCommit: string | null, installation: Installation): boolean {
  const { running_commit: running } = installation;
  return firstCommit !== null && running !== null && running !== firstCommit && !isUnderWay(installation);
}

export const isSilentForLong = (since: number, now: number) => now - since >= LONG_SILENCE_MS;
