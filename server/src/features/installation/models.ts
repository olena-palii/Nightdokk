import { z } from 'zod';
import { Time } from '../../core/time.ts';
import { type MissingCommit, shortCommit, type UpdateStatus } from '../updates/models.ts';

export const UNKNOWN_COMMIT = 'Nightdokk cannot read which commit it runs from.';
const STUCK =
  'The switch to the new version does not go on. If this stays so for a few minutes, ' +
  'stop Nightdokk on the computer and run npm start. It finishes the switch or goes back. ' +
  'When there is a corrected version, npm run update in a terminal installs it.';

export const InstallationPhase = z.enum(['none', 'preparing', 'switching', 'stuck', 'done', 'already_running', 'failed']);
type InstallationPhase = z.infer<typeof InstallationPhase>;

export interface LastUpdate {
  readonly finished_at: Time | null;
  readonly count: number;
  readonly commits: readonly MissingCommit[];
}

export interface Installation {
  readonly phase: InstallationPhase;
  readonly step: string | null;
  readonly short_commit: string | null;
  readonly problem: string | null;
  readonly blocked: string | null;
  readonly running_commit: string | null;
  readonly start_again: boolean;
  readonly run: string | null;
  readonly image_command: string | null;
  readonly last_update: LastUpdate | null;
  readonly never_updated: boolean;
}

const NOTHING: Installation = {
  phase: 'none',
  step: null,
  short_commit: null,
  problem: null,
  blocked: null,
  running_commit: null,
  start_again: false,
  run: null,
  image_command: null,
  last_update: null,
  never_updated: false,
};

export const anInstallation = (fields: Partial<Installation> = {}): Installation => ({ ...NOTHING, ...fields });

export const isUnderWay = ({ phase }: Installation): boolean => phase === 'preparing' || phase === 'switching';

const InstalledVersion = z.object({
  commit: z.string().nullable(),
  folder: z.string().nullable().default(null),
  installedAt: Time.nullable().default(null),
});

const UpdateRecord = z.object({
  id: z.string().nullable().default(null),
  phase: z.string(),
  step: z.string().nullable().default(null),
  to: InstalledVersion.nullable().default(null),
  problem: z.string().nullable().default(null),
  finishedAt: Time.nullable().default(null),
});

export const CommandStatus = z.object({
  update: UpdateRecord.nullable(),
  commandRuns: z.boolean(),
  supervised: z.boolean(),
  startAgain: z.boolean().nullable(),
  current: InstalledVersion.nullable().default(null),
  previous: InstalledVersion.nullable().default(null),
});
export type CommandStatus = z.output<typeof CommandStatus>;

const isStuck = ({ update, commandRuns, supervised }: CommandStatus): boolean => !supervised || (update?.phase === 'ready' && !commandRuns);

export interface InstalledChange {
  readonly before: string | null;
  readonly after: string;
  readonly folder: string;
  readonly finished_at: Time | null;
}

export const isSameChange = (one: InstalledChange, other: InstalledChange): boolean =>
  one.before === other.before && one.after === other.after && one.folder === other.folder && one.finished_at === other.finished_at;

export function installedChange(
  { current: after, previous: before, update }: CommandStatus,
  running: string | null,
): InstalledChange | null {
  if (after === null || after.folder === null || before === null) return null;
  if (after.commit === null || after.commit !== running) return null;
  const finished_at = update?.phase === 'done' ? update.finishedAt : after.installedAt;
  return { before: before.commit, after: after.commit, folder: after.folder, finished_at };
}

type Stored = NonNullable<CommandStatus['update']>;

function phaseOf(status: CommandStatus, { phase }: Stored, isRunning: boolean): InstallationPhase {
  switch (phase) {
    case 'preparing':
    case 'failed':
      return phase;
    case 'ready':
    case 'trying':
      return isStuck(status) ? 'stuck' : 'switching';
    case 'done':
    case 'already_running':
      return isRunning ? phase : 'none';
    default:
      return 'none';
  }
}

function problemOf(phase: InstallationPhase, { problem }: Stored): string | null {
  if (phase === 'stuck') return STUCK;
  return phase === 'failed' ? problem : null;
}

export function installationOf(status: CommandStatus, running: string | null): Installation {
  const { update, startAgain } = status;
  if (update === null) return anInstallation();
  const commit = update.to?.commit ?? null;
  const phase = phaseOf(status, update, commit !== null && commit === running);
  if (phase === 'none') return anInstallation();
  if (phase === 'preparing') return anInstallation({ phase, step: update.step });
  return anInstallation({
    phase,
    short_commit: commit === null ? null : shortCommit(commit),
    problem: problemOf(phase, update),
    start_again: phase === 'done' && startAgain !== false,
  });
}

export function reasonNotToUpdate(shown: Installation, version: UpdateStatus): string | null {
  if (isUnderWay(shown)) return null;
  if (shown.phase === 'stuck') return 'An update is not finished.';
  if (version.commit === null) return UNKNOWN_COMMIT;
  if (version.checked_at === null) {
    return version.state === 'checking'
      ? 'Nightdokk is comparing this version with main.'
      : 'This version could not be compared with main.';
  }
  if (version.ahead === 0) return null;
  return (
    'This version has commits that main does not have, and an update would leave them ' +
    'out. Run npm run update on the computer. It says how to leave them.'
  );
}
