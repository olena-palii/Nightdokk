import { formatRoute } from '@/domain/route';
import { useUpdatesStore } from '@/store/updates';
import { cx, focusRing } from '@/ui';
import { VersionLabel } from './VersionLabel';

export function VersionStatus({ onOpen }: { onOpen: () => void }) {
  const { version } = useUpdatesStore();
  if (version.status === 'loading') return null;
  const running = version.status === 'ready' ? version.value : null;
  const label = running ? <VersionLabel version={running} /> : 'Version unavailable';
  return (
    <div className="min-w-0 px-2">
      {running?.short_commit ? <p className="text-style-code text-heading">{running.short_commit}</p> : null}
      {running?.state === 'up_to_date' ? (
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
