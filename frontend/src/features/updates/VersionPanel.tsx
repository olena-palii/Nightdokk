import { formatAgo } from '@/domain/format';
import { isUnderWay, type Installation, type InstallationView, type LastUpdate } from '@/domain/installation';
import { minutesSince } from '@/domain/remoteAccess';
import { useInstallationStore } from '@/store/installation';
import { TitledPanel, useNow } from '@/ui';
import { Commits } from './Commits';
import { Good } from './Good';

function When({ finishedAt }: { finishedAt: string | null }) {
  const now = useNow();
  if (finishedAt === null) return 'Updated';
  const minutes = minutesSince(finishedAt, now);
  return minutes === 0 ? <Good>Updated just now</Good> : `Updated ${formatAgo(minutes)}`;
}

function Installed({ last }: { last: LastUpdate }) {
  const { count, commits, finished_at: finishedAt } = last;
  return (
    <>
      <div>
        <p className="text-style-body font-semibold">
          <When finishedAt={finishedAt} />
        </p>
        {count === 0 ? null : (
          <p className="text-style-caption">
            {count === 1 ? 'This commit was installed.' : `These ${String(count)} commits were installed.`}
          </p>
        )}
      </div>
      <Commits commits={commits} count={count} />
    </>
  );
}

function AtComputer({ value }: { value: Installation }) {
  if (isUnderWay(value)) return null;
  return (
    <>
      {value.phase === 'done' && value.start_again ? (
        <p className="text-style-body font-semibold">
          At the computer: Stop Nightdokk and run npm start. A part of this update works only after that.
        </p>
      ) : null}
      {value.image_command === null ? null : (
        <p className="text-style-body font-semibold">
          At the computer: Run {value.image_command}. The session image is missing or was not built for this version, so new agents may not
          work.
        </p>
      )}
    </>
  );
}

function NoUpdate({ neverUpdated }: { neverUpdated: boolean }) {
  if (neverUpdated) return <p className="text-style-body font-semibold">Not updated yet</p>;
  return <p className="text-style-caption">It is not known when this version was installed.</p>;
}

function Content({ value }: { value: Installation }) {
  const { last_update: last, never_updated: neverUpdated } = value;
  return (
    <>
      {last ? <Installed last={last} /> : null}
      {last === null ? <NoUpdate neverUpdated={neverUpdated} /> : null}
    </>
  );
}

function State({ installation }: { installation: InstallationView }) {
  const { starting } = useInstallationStore();
  switch (installation.status) {
    case 'unavailable':
      return <NoUpdate neverUpdated={false} />;
    case 'loading':
    case 'restarting':
      return installation.before ? <Content value={installation.before} /> : <p className="text-style-caption">Loading…</p>;
    case 'ready':
      return (
        <>
          <Content value={installation.value} />
          {starting ? null : <AtComputer value={installation.value} />}
        </>
      );
  }
}

export function VersionPanel({ shortCommit, installation }: { shortCommit: string | null; installation: InstallationView }) {
  return (
    <TitledPanel title="Version" aside={<span className="text-style-code">{shortCommit ?? 'Unknown'}</span>}>
      <div className="space-y-2 px-4 py-3">
        <State installation={installation} />
      </div>
    </TitledPanel>
  );
}
