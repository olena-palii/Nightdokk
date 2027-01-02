import type { Run } from '@/domain/types';
import { standingOf } from '@/features/home-standing/standing';

export function runsAtAddress(search: string, runs: Run[]): Run[] {
  return new URLSearchParams(search).get('memory') === 'taken' ? runs.filter((run) => standingOf(run) !== 'running') : runs;
}
