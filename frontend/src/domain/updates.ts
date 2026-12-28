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
  keeps_running: boolean;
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

const PARTS: Record<ChangeKind, string> = {
  page: 'the interface',
  code: 'the server',
  migration: 'the database',
  packages: 'the installed packages',
  image: 'the agent image',
  start_scripts: 'the start scripts',
};

export interface UpdateContents {
  summary: string;
  atComputer: string | null;
}

type Contents = Pick<RunningVersion, 'behind' | 'brings' | 'keeps_running'>;

function whatChanges(brings: readonly ChangeKind[]): string {
  const parts = brings.map((kind) => PARTS[kind]);
  const last = parts.pop();
  if (last === undefined) return 'Nightdokk itself does not change, only files such as documentation or tests.';
  if (parts.length === 0) return `Only ${last} ${last.endsWith('s') ? 'change' : 'changes'}.`;
  const all = `${parts.join(', ')} and ${last} change.`;
  return all.charAt(0).toUpperCase() + all.slice(1);
}

function restart({ brings, keeps_running: keepsRunning }: Contents): string[] {
  if (keepsRunning) return ['Nightdokk does not restart.'];
  return brings.every((kind) => kind === 'start_scripts') ? [] : ['Nightdokk restarts by itself.'];
}

export function updateContents(version: Contents): UpdateContents | null {
  const { behind, brings } = version;
  if (behind === 0) return null;
  const sentences = [
    whatChanges(brings),
    ...restart(version),
    ...(brings.includes('image') ? ['The update can take several minutes longer.'] : []),
  ];
  return {
    summary: sentences.join(' '),
    atComputer: brings.includes('start_scripts') ? 'After the update, stop Nightdokk at the computer and run npm start.' : null,
  };
}

export function commitTitle(title: string): string {
  const plain = title.replace(/^[a-z]+(\([^)]*\))?!?:\s+/, '');
  return plain.charAt(0).toUpperCase() + plain.slice(1);
}
