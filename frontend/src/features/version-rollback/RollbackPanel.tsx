import { formatAgo } from '@/domain/format';
import { minutesSince } from '@/domain/remoteAccess';
import { changingBack, goingAway, rollbackWarning, type VersionRollback } from '@/domain/versionRollback';
import { RecordLink } from '@/features/linked-text/RecordLink';
import { Button, TitledPanel, useNow } from '@/ui';
import { Commits } from '@/features/updates/Commits';

interface Props {
  offer: VersionRollback;
  rolledBack: boolean;
  busy: boolean;
  onRollBack: () => void;
}

export function RollbackPanel({ offer, rolledBack, busy, onRollBack }: Props) {
  const now = useNow();
  const from = formatAgo(minutesSince(offer.installedAt, now), now);
  const warning = rollbackWarning(offer.warning);
  if (rolledBack)
    return (
      <TitledPanel title="Rollback">
        <div className="px-4 py-3">
          <p className="text-style-body font-semibold">You are on the version from {from}</p>
          <p className="text-style-caption">You can go back one version, not further.</p>
        </div>
      </TitledPanel>
    );
  return (
    <TitledPanel title="Rollback">
      <div className="px-4 py-3">
        <p className="text-style-body font-semibold">To the version from {from}</p>
        <p className="text-style-caption">Nightdokk restarts. Nothing you saved is lost.</p>
      </div>
      <section aria-label="What goes away" className="space-y-3 border-t border-divider px-4 py-3">
        <div>
          <h3 className="text-style-subheading">{goingAway(offer.changes.length)}</h3>
          <p className="text-style-body">{changingBack(offer.brings)}</p>
          {warning === null ? null : <p className="text-style-body font-semibold wrap-anywhere">{warning}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <Button disabled={busy || offer.warning.kind === 'impossible'} onClick={onRollBack}>
            Rollback and reload
          </Button>
          <span className="text-style-body">
            <RecordLink to={{ page: 'history' }}>Only one change is bad? Open Project history</RecordLink>
          </span>
        </div>
        <Commits commits={offer.changes} count={offer.changes.length} />
      </section>
    </TitledPanel>
  );
}
