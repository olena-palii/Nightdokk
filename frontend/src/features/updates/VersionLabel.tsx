import { versionLabel, type RunningVersion } from '@/domain/updates';
import { Good } from './Good';

export function VersionLabel({ version }: { version: Pick<RunningVersion, 'state' | 'behind'> }) {
  const label = versionLabel(version);
  return version.state === 'up_to_date' ? <Good>{label}</Good> : label;
}
