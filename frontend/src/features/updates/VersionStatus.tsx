import { formatRoute } from '@/domain/route';
import { isUnderWay, versionLabel, type RunningVersion } from '@/domain/updates';
import { useUpdatesStore } from '@/store/updates';
import { cx, focusRing } from '@/ui';

function labelOf(running: RunningVersion | null, silentSince: number | null): string {
  if (running === null) return 'Version unavailable';
  if (silentSince !== null) return 'Restarting…';
  return isUnderWay(running) ? 'Updating…' : versionLabel(running);
}

export function VersionStatus({ onOpen }: { onOpen: () => void }) {
  const { version, silentSince } = useUpdatesStore();
  if (version.status === 'loading') return null;
  const running = version.status === 'ready' ? version.value : null;
  const label = labelOf(running, silentSince);
  return (
    <div className="min-w-0 px-2">
      {running?.short_commit ? <p className="text-style-code text-heading">{running.short_commit}</p> : null}
      {running?.state === 'up_to_date' && !isUnderWay(running) ? (
        <p className="text-style-caption">{label}</p>
      ) : (
        <a
          href={formatRoute({ page: 'settings', section: 'update' })}
          onClick={onOpen}
          className={cx('touch-target text-style-caption underline underline-offset-2 hover:text-heading', focusRing)}>
          {label}
        </a>
      )}
    </div>
  );
}
