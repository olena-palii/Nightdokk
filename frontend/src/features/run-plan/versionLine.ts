import { formatAgo } from '@/domain/format';
import type { PlanVersion } from '@/domain/runPlan';

export function versionLine({ change, minutesAgo }: PlanVersion): string {
  return `${change ? 'Changed by the work agent' : 'First version'} · ${formatAgo(minutesAgo)}`;
}
