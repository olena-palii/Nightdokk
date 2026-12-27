export interface MissingCommit {
  commit: string;
  short_commit: string;
  title: string;
}

export type UpdateState =
  'checking' | 'up_to_date' | 'behind' | 'diverged' | 'local_changes' | 'no_remote' | 'check_failed' | 'unknown_version';

export interface Installation {
  phase: 'none' | 'preparing' | 'switching' | 'stuck' | 'done' | 'failed';
  step: string | null;
  short_commit: string | null;
  problem: string | null;
  finished_at: string | null;
  start_again: boolean | null;
  build_image: boolean | null;
  blocked: string | null;
}

export interface RunningVersion {
  state: UpdateState;
  commit: string | null;
  short_commit: string | null;
  has_local_changes: boolean;
  ahead: number;
  behind: number;
  missing: readonly MissingCommit[];
  checked_at: string | null;
  installation: Installation;
}

type Counts = Pick<RunningVersion, 'ahead' | 'behind'>;

const commits = (count: number) => `${String(count)} ${count === 1 ? 'commit' : 'commits'}`;

const LABELS: Record<Exclude<UpdateState, 'behind'>, string> = {
  checking: 'Checking for updates',
  up_to_date: 'Up to date',
  diverged: 'Differs from main',
  local_changes: 'Local changes',
  no_remote: 'Nothing to compare with',
  check_failed: 'Could not check',
  unknown_version: 'Unknown version',
};

export function versionLabel({ state, behind }: Pick<RunningVersion, 'state' | 'behind'>): string {
  return state === 'behind' ? `${commits(behind)} behind main` : LABELS[state];
}

function comparison({ ahead, behind }: Counts): string {
  if (ahead === 0) return behind === 0 ? 'had every commit of main' : `was ${commits(behind)} behind main`;
  const own = `had ${commits(ahead)} that main does not have`;
  return behind === 0 ? own : `${own} and was ${commits(behind)} behind it`;
}

function lastComparison(version: RunningVersion): string {
  return version.checked_at === null ? '' : ` At the last successful check this version ${comparison(version)}.`;
}

function stateNote(version: RunningVersion): string {
  switch (version.state) {
    case 'checking':
      return 'Nightdokk is comparing this version with main.';
    case 'up_to_date':
      return 'This version has every commit of main.';
    case 'behind':
      return 'Main has commits that this version does not.';
    case 'diverged':
      return `At the last successful check this version ${comparison(version)}.`;
    case 'local_changes':
      return 'This version has every commit of main.';
    case 'no_remote':
      return `The repository Nightdokk runs from has no remote named origin.${lastComparison(version)}`;
    case 'check_failed':
      return `Main could not be compared with this version. Nightdokk tries again every 5 minutes.${lastComparison(version)}`;
    case 'unknown_version':
      return 'Nightdokk could not read which commit it runs from.';
  }
}

export function versionNote(version: RunningVersion): string {
  const note = stateNote(version);
  return version.has_local_changes ? `${note} Its files were changed after that commit.` : note;
}

export type VersionAnswer = { status: 'loading' } | { status: 'ready'; value: RunningVersion } | { status: 'unavailable'; reason: string };

export interface FollowedVersion {
  version: VersionAnswer;
  silentSince: number | null;
}

export const NOTHING_KNOWN: FollowedVersion = { version: { status: 'loading' }, silentSince: null };

export function isUnderWay({ installation }: Pick<RunningVersion, 'installation'>): boolean {
  return installation.phase === 'preparing' || installation.phase === 'switching';
}

export function afterAnswer(value: RunningVersion): FollowedVersion {
  return { version: { status: 'ready', value }, silentSince: null };
}

export function afterSilence(known: FollowedVersion, reason: string, now: number): FollowedVersion {
  const { version, silentSince } = known;
  if (version.status === 'ready' && isUnderWay(version.value)) return { version, silentSince: silentSince ?? now };
  return { version: { status: 'unavailable', reason }, silentSince: null };
}

const FOLLOW_MS = 1_000;
const RETRY_MS = 3_000;
const IDLE_MS = 10_000;

export function nextLook({ version }: FollowedVersion): number {
  if (version.status !== 'ready') return RETRY_MS;
  return isUnderWay(version.value) ? FOLLOW_MS : IDLE_MS;
}

const LONG_SILENCE_MS = 3 * 60_000;

export function progressText({ installation }: Pick<RunningVersion, 'installation'>, silentSince: number | null, now: number): string {
  if (silentSince !== null) {
    return now - silentSince < LONG_SILENCE_MS
      ? 'Nightdokk is restarting. This page reloads when the new version answers.'
      : 'Nightdokk has not answered for more than 3 minutes. Look at the terminal window of npm start on the computer. This page keeps trying.';
  }
  if (installation.phase === 'switching') return `Switching to version ${installation.short_commit ?? 'unknown'}. Nightdokk restarts.`;
  const step = installation.step ?? 'starting';
  return `${step.charAt(0).toUpperCase()}${step.slice(1)}…`;
}

export function whyNoUpdate(version: RunningVersion): string | null {
  if (version.installation.blocked !== null) return version.installation.blocked;
  if (version.behind > 0) return null;
  return version.state === 'up_to_date' || version.state === 'local_changes' ? 'There is nothing to install.' : stateNote(version);
}

export function showsUpdate(version: RunningVersion): boolean {
  const { phase, start_again, build_image } = version.installation;
  if (version.behind > 0 || version.commit === null || start_again === true || build_image === true) return true;
  return phase !== 'none' && !(phase === 'failed' && version.state === 'up_to_date');
}
