import { formatAgo } from '@/domain/format';
import type { PlanVersion } from '@/domain/runPlan';

export function versionLine({ change, minutesAgo }: PlanVersion): string {
  return `${change ? `Changed by ${change.by}` : 'First version'} · ${formatAgo(minutesAgo)}`;
}
