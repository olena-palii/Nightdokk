import { NoAnswerError } from '@/api/client';
import type { Connection } from '@/domain/orchestratorRuns';

export function connectionOf(answered: boolean, problem: unknown): Connection {
  if (problem instanceof NoAnswerError && !answered) return 'loading';
  if (problem !== null) return 'offline';
  return answered ? 'live' : 'loading';
}
