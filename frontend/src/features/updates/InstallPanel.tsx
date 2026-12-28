import { canStart, isUnderWay, isSilentForLong, type Installation, type InstallationView } from '@/domain/installation';
import { updateContents } from '@/domain/updates';
import { useInstallationStore } from '@/store/installation';
import { useUpdatesStore } from '@/store/updates';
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

function Contents() {
  const { version } = useUpdatesStore();
  const contents = version.status === 'ready' ? updateContents(version.value) : null;
  if (contents === null) return null;
  return (
    <section aria-label="What this update brings" className="space-y-2">
      <h3 className="text-style-subheading">What this update brings</h3>
      <p className="text-style-body">{contents.summary}</p>
      <ul className="list-disc space-y-1 pl-5">
        {contents.changes.map(({ name, note, atComputer }) => (
          <li key={name}>
            <span className="text-style-body">{name}</span>
            {note ? <p className="text-style-caption">{note}</p> : null}
            {atComputer ? <p className="text-style-body font-semibold">At the computer: {atComputer}</p> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

function OldImage({ value }: { value: Installation }) {
  if (!value.image_is_old || isUnderWay(value)) return null;
  return (
    <p className="text-style-body font-semibold">
      At the computer: Run npm run image:build, or npm run image:build -- --here if you started Nightdokk with --here. The session image is
      missing or was not built for this version, so new agents may not work.
    </p>
  );
}

export function InstallPanel() {
  const { installation, starting, startProblem, startUpdate } = useInstallationStore();
  const { version } = useUpdatesStore();
  const isCompared = version.status === 'ready' && version.value.checked_at !== null;
  const blocked = installation.status === 'ready' ? installation.value.blocked : null;
  return (
    <TitledPanel title="Update">
      <div className="space-y-3 px-4 py-3">
        <State installation={installation} />
        {installation.status === 'ready' ? <OldImage value={installation.value} /> : null}
        {blocked === null ? null : <p className="text-style-caption">{blocked}</p>}
        {installation.status === 'ready' && blocked === null ? <Contents /> : null}
        {startProblem === null ? null : <Problem>{startProblem}</Problem>}
        <Button variant="primary" disabled={starting || !isCompared || !canStart(installation)} onClick={startUpdate}>
          Update and reload
        </Button>
      </div>
    </TitledPanel>
  );
}
