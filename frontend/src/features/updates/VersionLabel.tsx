import { CircleCheck } from 'lucide-react';
import { versionLabel, type RunningVersion } from '@/domain/updates';

export function VersionLabel({ version }: { version: Pick<RunningVersion, 'state' | 'behind'> }) {
  if (version.state !== 'up_to_date') return versionLabel(version);
  return (
    <span className="inline-flex items-center gap-1.5">
      <CircleCheck size={16} aria-hidden className="shrink-0 text-success-text" />
      {versionLabel(version)}
    </span>
  );
}
