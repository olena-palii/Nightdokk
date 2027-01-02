import type { ReactNode } from 'react';
import { LoaderCircle } from 'lucide-react';
import { formatAgo } from '@/domain/format';
import { canStart, installationStep } from '@/domain/installation';
import { minutesSince } from '@/domain/remoteAccess';
import { versionNote, type RunningVersion } from '@/domain/updates';
import { useInstallationStore, useIsUpdating } from '@/store/installation';
import { Button, TitledPanel, useNow } from '@/ui';
import { Problem } from './Problem';
import { UpdateContents } from './UpdateContents';
import { VersionLabel } from './VersionLabel';

function LastCheck({ version }: { version: RunningVersion }) {
  const now = useNow();
  if (version.checked_at === null)
    return version.state === 'check_failed' ? <p className="text-style-caption">No successful check since Nightdokk started</p> : null;
  return <p className="text-style-caption">Last successful check {formatAgo(minutesSince(version.checked_at, now), now)}</p>;
}

function Status({ version, checkButton }: { version: RunningVersion; checkButton: ReactNode }) {
  const note = versionNote(version);
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="text-style-body font-semibold">
          <VersionLabel version={version} />
        </p>
        {note === null ? null : <p className="text-style-caption">{note}</p>}
        <LastCheck version={version} />
      </div>
      {version.commit === null ? null : checkButton}
    </div>
  );
}

function UpdateButton() {
  const { installation, startUpdate } = useInstallationStore();
  const isBusy = useIsUpdating();
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button variant="primary" disabled={isBusy || !canStart(installation)} onClick={startUpdate}>
        {isBusy ? (
          <>
            <LoaderCircle aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" />
            Updating…
          </>
        ) : (
          'Update and reload'
        )}
      </Button>
      {isBusy ? (
        <span role="status" className="text-style-body min-w-0">
          {installationStep(installation)}
        </span>
      ) : null}
    </div>
  );
}

function InstallationProblem() {
  const { installation, lastRead, starting } = useInstallationStore();
  if (installation.status === 'unavailable') return <Problem>The state of the update is unavailable: {installation.reason}</Problem>;
  const known = installation.status === 'ready' ? installation.value : lastRead;
  if (known === null || installation.status === 'restarting' || starting) return null;
  const { phase, problem, blocked } = known;
  const reason = problem ?? 'The reason is unknown.';
  return (
    <>
      {phase === 'stuck' ? <Problem>{reason}</Problem> : null}
      {phase === 'failed' ? (
        <Problem>The last update failed: {reason.replace(/\.?\s*$/, '.')} The previous version keeps running.</Problem>
      ) : null}
      {blocked === null ? null : <p className="text-style-caption">{blocked}</p>}
    </>
  );
}

function Installing({ version, note }: { version: RunningVersion | null; note: ReactNode }) {
  const { installation, startProblem } = useInstallationStore();
  const isBehind = version !== null && version.behind > 0;
  const isBusy = useIsUpdating();
  const canInstall = isBusy || canStart(installation);
  return (
    <div className="space-y-3 border-t border-divider px-4 py-3 empty:hidden">
      <UpdateContents version={version} canInstall={canInstall}>
        {isBehind && !isBusy ? note : null}
        {isBehind || isBusy ? <UpdateButton /> : null}
        {startProblem === null ? null : <Problem>{startProblem}</Problem>}
        <InstallationProblem />
      </UpdateContents>
    </div>
  );
}

interface Props {
  version: RunningVersion | null;
  versionProblem: ReactNode;
  checkButton: ReactNode;
  note: ReactNode;
}

export function InstallPanel({ version, versionProblem, checkButton, note }: Props) {
  const isBusy = useIsUpdating();
  return (
    <TitledPanel title="Update">
      <div className="space-y-2 px-4 py-3 empty:hidden">
        {version === null ? null : <Status version={version} checkButton={isBusy ? null : checkButton} />}
        {versionProblem}
      </div>
      <Installing version={version} note={note} />
    </TitledPanel>
  );
}
