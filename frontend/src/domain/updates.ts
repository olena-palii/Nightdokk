export interface MissingCommit {
  commit: string;
  short_commit: string;
  title: string;
}

export type UpdateState =
  'checking' | 'up_to_date' | 'behind' | 'diverged' | 'local_changes' | 'no_remote' | 'check_failed' | 'unknown_version';

export type ChangeKind = 'page' | 'code' | 'migration' | 'packages' | 'image' | 'start_scripts';

export interface RunningVersion {
  state: UpdateState;
  commit: string | null;
  short_commit: string | null;
  has_local_changes: boolean;
  ahead: number;
  behind: number;
  missing: readonly MissingCommit[];
  brings: readonly ChangeKind[];
  checked_at: string | null;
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

interface Change {
  name: string;
  note?: string;
  atComputer?: string;
}

const CHANGES: Record<ChangeKind, Change> = {
  page: { name: 'The page' },
  code: { name: 'Other code' },
  migration: {
    name: 'A database migration',
    note: 'If the new version changes the database and then does not start, Nightdokk stays down until someone is at the computer.',
  },
  packages: { name: 'New packages', note: 'The update installs them.' },
  image: {
    name: 'A changed session image',
    note: 'The update builds it, which can take several minutes. Agents that already work keep the old one.',
  },
  start_scripts: {
    name: 'Changed scripts of npm start',
    atComputer: 'Stop Nightdokk after the update and run npm start. Until then the old scripts keep running.',
  },
};

export interface UpdateContents {
  summary: string;
  changes: readonly Change[];
}

type Contents = Pick<RunningVersion, 'behind' | 'brings' | 'has_local_changes'>;

function whatChanges(brings: readonly ChangeKind[]): string {
  if (brings.length === 0) return 'Only files that Nightdokk does not run, such as documentation or tests. ';
  return brings.every((kind) => kind === 'page') ? 'Only the page changes. ' : '';
}

function summaryOf({ brings, has_local_changes: changed }: Contents): string {
  if (brings.some((kind) => CHANGES[kind].atComputer)) return 'Something must be done at the computer after this update.';
  const work = changed
    ? 'Files of the running version were changed on the computer, so it may need a new npm start after the update.'
    : 'Nothing to do at the computer.';
  return whatChanges(brings) + work;
}

export function updateContents(version: Contents): UpdateContents | null {
  return version.behind === 0 ? null : { summary: summaryOf(version), changes: version.brings.map((kind) => CHANGES[kind]) };
}
