import { LoaderCircle } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { formatAgo } from '@/domain/format';
import { minutesSince } from '@/domain/remoteAccess';
import { isUnderWay, progressText, whyNoUpdate, type RunningVersion } from '@/domain/updates';
import { useRemoteAccessStore } from '@/store/remoteAccess';
import { useUpdatesStore } from '@/store/updates';
import { Button, TitledPanel, TroubleNote, useNow } from '@/ui';

function Trouble({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div role="alert" className="space-y-1">
      <p className="text-style-body font-semibold text-danger-text">{title}</p>
      <p className="text-style-body wrap-anywhere whitespace-pre-line">{children}</p>
    </div>
  );
}

function Outcome({ version }: { version: RunningVersion }) {
  const now = useNow();
  const { phase, problem, short_commit, finished_at } = version.installation;
  if (phase === 'done') {
    return (
      <p role="status" className="text-style-body">
        Nightdokk was updated to version {short_commit}
        {finished_at === null ? '' : ` ${formatAgo(minutesSince(finished_at, now))}`}.
      </p>
    );
  }
  if (phase === 'stuck') return <Trouble title="The update does not go on.">{problem}</Trouble>;
  if (phase !== 'failed') return null;
  return <Trouble title={`The last update failed. Version ${version.short_commit ?? 'unknown'} is running.`}>{problem}</Trouble>;
}

function LeftToDo({ version }: { version: RunningVersion }) {
  const { start_again, build_image } = version.installation;
  if (!start_again && !build_image) return null;
  return (
    <div className="space-y-1">
      <p className="text-style-subheading">Left to do on the computer</p>
      <ul className="list-disc space-y-1 pl-5 text-style-body">
        {build_image ? (
          <li>
            The session image is older than this version. Build it with <code className="text-style-code">npm run image:build</code>.
          </li>
        ) : null}
        {start_again ? (
          <li>
            The scripts that run Nightdokk changed. When you can, stop Nightdokk and run <code className="text-style-code">npm start</code>.
          </li>
        ) : null}
      </ul>
    </div>
  );
}

function DevicesWarning() {
  const { status, enabled, available, problem } = useRemoteAccessStore();
  if (status !== 'ready' || !enabled || available) return null;
  return (
    <TroubleNote tone="attention">
      Your devices cannot open Nightdokk now{problem === null ? '' : `: ${problem}`}. After the update a tablet or phone may not come back
      by itself.
    </TroubleNote>
  );
}

function Progress({ version }: { version: RunningVersion }) {
  const { silentSince } = useUpdatesStore();
  const now = useNow();
  const { problem } = version.installation;
  return (
    <div className="space-y-1">
      <p role="status" className="text-style-body flex items-start gap-2">
        <LoaderCircle aria-hidden="true" className="mt-1 size-3.5 shrink-0 animate-spin motion-reduce:animate-none" />
        <span className="min-w-0">{progressText(version, silentSince, now)}</span>
      </p>
      {problem === null ? null : <p className="text-style-body wrap-anywhere">{problem}</p>}
    </div>
  );
}

function StartUpdate({ version }: { version: RunningVersion }) {
  const { install } = useUpdatesStore();
  const [asking, setAsking] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const noteId = useId();
  const refusal = whyNoUpdate(version);
  const start = async () => {
    setAsking(true);
    setFailure(null);
    try {
      await install();
    } catch (error) {
      setFailure(error instanceof Error ? error.message : String(error));
    } finally {
      setAsking(false);
    }
  };
  return (
    <div className="space-y-3">
      {refusal === null ? <DevicesWarning /> : null}
      <p id={noteId} className="text-style-body">
        {refusal ?? 'Installs the newest version, restarts Nightdokk and reloads this page. Agents keep working.'}
        {refusal === null && version.has_local_changes ? ' The changed files of this version stay in its folder and are not used.' : ''}
      </p>
      <Button variant="primary" disabled={asking || refusal !== null} aria-describedby={noteId} onClick={() => void start()}>
        Update and reload
      </Button>
      {failure === null ? null : <Trouble title="The update was not started.">{failure}</Trouble>}
    </div>
  );
}

export function InstallUpdate({ version }: { version: RunningVersion }) {
  const { behind, commit, installation } = version;
  const offered = behind > 0 || commit === null || installation.phase === 'failed';
  return (
    <TitledPanel title="Update">
      <div className="space-y-4 px-4 py-3">
        <Outcome version={version} />
        <LeftToDo version={version} />
        {isUnderWay(version) ? <Progress version={version} /> : null}
        {!isUnderWay(version) && offered ? <StartUpdate version={version} /> : null}
      </div>
    </TitledPanel>
  );
}
