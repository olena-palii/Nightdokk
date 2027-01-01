import type { Connection } from '@/domain/orchestratorRuns';

export function connectionOf(answered: boolean, problem: unknown): Connection {
  if (problem !== null) return 'offline';
  return answered ? 'live' : 'loading';
}
