import { formatAgo } from '@/domain/format';
import type { PlanVersion } from '@/domain/runPlan';

export function versionLine({ change, minutesAgo }: PlanVersion): string {
  return `${change ? 'Changed by the coordinator' : 'First version'} · ${formatAgo(minutesAgo)}`;
}
