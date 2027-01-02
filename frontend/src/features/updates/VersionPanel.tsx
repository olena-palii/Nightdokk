import { formatAgo } from '@/domain/format';
import type { Installation, LastUpdate } from '@/domain/installation';
import { minutesSince } from '@/domain/remoteAccess';
import { useInstallationStore, useIsUpdating } from '@/store/installation';
import { TitledPanel, useNow } from '@/ui';
import { Commits } from './Commits';
import { Good } from './Good';

function When({ finishedAt }: { finishedAt: string | null }) {
  const now = useNow();
  if (finishedAt === null) return 'Updated';
  const minutes = minutesSince(finishedAt, now);
  return minutes === 0 ? <Good>Updated just now</Good> : `Updated ${formatAgo(minutes, now)}`;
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

function History() {
  const { installation, lastRead } = useInstallationStore();
  if (lastRead?.last_update) return <Installed last={lastRead.last_update} />;
  if (lastRead || installation.status === 'unavailable') return <NoUpdate neverUpdated={lastRead?.never_updated === true} />;
  return <p className="text-style-caption">Loading…</p>;
}

export function VersionPanel({ shortCommit }: { shortCommit: string | null }) {
  const { installation, lastRead } = useInstallationStore();
  const isUpdating = useIsUpdating();
  const known = installation.status === 'ready' ? installation.value : lastRead;
  const commit = lastRead?.running_commit?.slice(0, 7) ?? shortCommit;
  return (
    <TitledPanel title="Version" aside={<span className="text-style-code">{commit ?? 'Unknown'}</span>}>
      <div className="space-y-2 px-4 py-3">
        <History />
        {known === null || isUpdating ? null : <AtComputer value={known} />}
      </div>
    </TitledPanel>
  );
}
