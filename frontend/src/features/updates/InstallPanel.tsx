import { canStart, isSilentForLong, type Installation, type InstallationView } from '@/domain/installation';
import { useInstallationStore } from '@/store/installation';
import { Button, TitledPanel, useNow } from '@/ui';

const ABOUT =
  'Installs the newest main and reloads this page. Agents keep working. If the new version does not work, the previous version keeps running.';

function Progress({ children }: { children: string }) {
  return (
    <p role="status" className="text-style-body">
      {children}
    </p>
  );
}

function Problem({ children }: { children: string }) {
  return (
    <p role="alert" className="text-style-body whitespace-pre-wrap wrap-anywhere text-danger-text">
      {children}
    </p>
  );
}

function Restarting({ since }: { since: number }) {
  const now = useNow();
  if (!isSilentForLong(since, now)) return <Progress>Nightdokk is restarting. This page continues when it answers.</Progress>;
  return (
    <Problem>
      Nightdokk has not answered for more than 5 minutes. Look at its terminal on the computer. If it does not run there, start it with npm
      start.
    </Problem>
  );
}

const nameOf = (commit: string | null) => (commit === null ? '' : ` ${commit}`);

function Updated({ value }: { value: Installation }) {
  return (
    <p className="text-style-body">
      Nightdokk was updated to version{nameOf(value.short_commit)}.
      {value.start_again ? ' A part of it works only after you stop Nightdokk on the computer and run npm start.' : null}
    </p>
  );
}

function Phase({ value }: { value: Installation }) {
  const { phase, short_commit: commit, blocked } = value;
  const problem = value.problem ?? 'the reason is unknown';
  switch (phase) {
    case 'preparing':
      return <Progress>{`Installing another version: ${String(value.step)}. This takes a few minutes.`}</Progress>;
    case 'switching':
      return <Progress>{`Switching to version${nameOf(commit)}. Nightdokk will not answer for a moment.`}</Progress>;
    case 'stuck':
      return <Problem>{problem}</Problem>;
    case 'failed':
      return <Problem>{`The last update failed, and the previous version keeps running. ${problem}`}</Problem>;
    case 'done':
      return <Updated value={value} />;
    case 'already_running':
      return <p className="text-style-body">Nothing was installed, because version{nameOf(commit)} already runs.</p>;
    case 'none':
      return blocked === null ? <p className="text-style-caption">{ABOUT}</p> : null;
  }
}

function State({ installation }: { installation: InstallationView }) {
  switch (installation.status) {
    case 'loading':
      return <p className="text-style-caption">Loading…</p>;
    case 'unavailable':
      return <Problem>{`The state of the update is unavailable: ${installation.reason}`}</Problem>;
    case 'restarting':
      return <Restarting since={installation.since} />;
    case 'ready':
      return <Phase value={installation.value} />;
  }
}

export function InstallPanel() {
  const { installation, starting, startProblem, startUpdate } = useInstallationStore();
  const blocked = installation.status === 'ready' ? installation.value.blocked : null;
  return (
    <TitledPanel title="Update">
      <div className="space-y-3 px-4 py-3">
        <State installation={installation} />
        {blocked === null ? null : <p className="text-style-caption">{blocked}</p>}
        {startProblem === null ? null : <Problem>{startProblem}</Problem>}
        <Button variant="primary" disabled={starting || !canStart(installation)} onClick={startUpdate}>
          Update and reload
        </Button>
      </div>
    </TitledPanel>
  );
}
