import { warningBeforeUpdate, type RollbackWarning } from '@/domain/versionRollback';
import { RecordLink } from '@/features/linked-text/RecordLink';

export function BeforeUpdate({ next }: { next: RollbackWarning }) {
  const warning = warningBeforeUpdate(next);
  return warning === null ? null : <p className="text-style-body font-semibold wrap-anywhere">{warning}</p>;
}

export function AfterRollback() {
  return (
    <p className="text-style-body font-semibold">
      You rolled back the last update. An update brings the bad change back until it is repaired. Take it out in{' '}
      <RecordLink to={{ page: 'history' }}>Project history</RecordLink>, or tell the lead what was broken.
    </p>
  );
}
