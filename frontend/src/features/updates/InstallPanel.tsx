import type { ReactNode } from 'react';
import { LoaderCircle } from 'lucide-react';
import { formatAgo } from '@/domain/format';
import { canStart, goesOn, installationStep, isSilentForLong, type InstallationView } from '@/domain/installation';
import { minutesSince } from '@/domain/remoteAccess';
import { versionNote, type RunningVersion } from '@/domain/updates';
import { useInstallationStore } from '@/store/installation';
import { Button, TitledPanel, useNow } from '@/ui';
import { Problem } from './Problem';
import { UpdateContents } from './UpdateContents';
import { VersionLabel } from './VersionLabel';

function LastCheck({ version }: { version: RunningVersion }) {
  const now = useNow();
  if (version.checked_at === null)
    return version.state === 'check_failed' ? <p className="text-style-caption">No successful check since Nightdokk started</p> : null;
  const minutes = minutesSince(version.checked_at, now);
  return <p className="text-style-caption">Last successful check {minutes === 0 ? 'just now' : formatAgo(minutes)}</p>;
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
  const { installation, starting, startUpdate } = useInstallationStore();
  const isBusy = starting || goesOn(installation);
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

function LongSilence({ since }: { since: number }) {
  const now = useNow();
  if (!isSilentForLong(since, now)) return null;
  return (
    <Problem>
      Nightdokk has not answered for more than 5 minutes. Look at its terminal on the computer. If it does not run there, start it with npm
      start.
    </Problem>
  );
}

function InstallationProblem({ installation }: { installation: InstallationView }) {
  if (installation.status === 'restarting') return <LongSilence since={installation.since} />;
  if (installation.status === 'unavailable') return <Problem>The state of the update is unavailable: {installation.reason}</Problem>;
  if (installation.status === 'loading') return null;
  const { phase, problem, blocked } = installation.value;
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

function Installing({ version }: { version: RunningVersion | null }) {
  const { installation, starting, startProblem } = useInstallationStore();
  const isBehind = version !== null && version.behind > 0;
  const canInstall = installation.status === 'restarting' || (installation.status === 'ready' && installation.value.blocked === null);
  const action = (
    <>
      {isBehind || starting || goesOn(installation) ? <UpdateButton /> : null}
      {startProblem === null ? null : <Problem>{startProblem}</Problem>}
      <InstallationProblem installation={installation} />
    </>
  );
  return (
    <div className="space-y-3 border-t border-divider px-4 py-3 empty:hidden">
      {version === null ? (
        action
      ) : (
        <UpdateContents version={version} canInstall={canInstall}>
          {action}
        </UpdateContents>
      )}
    </div>
  );
}

interface Props {
  version: RunningVersion | null;
  versionProblem: ReactNode;
  checkButton: ReactNode;
}

export function InstallPanel({ version, versionProblem, checkButton }: Props) {
  const { installation, starting } = useInstallationStore();
  const isBusy = starting || goesOn(installation);
  return (
    <TitledPanel title="Update">
      <div className="space-y-2 px-4 py-3 empty:hidden">
        {version === null ? null : <Status version={version} checkButton={isBusy ? null : checkButton} />}
        {versionProblem}
      </div>
      <Installing version={version} />
    </TitledPanel>
  );
}
