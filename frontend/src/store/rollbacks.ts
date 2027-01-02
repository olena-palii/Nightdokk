import type { ReportedProblem } from '@/domain/leadRollback';
import type { Rollback } from '@/domain/rollback';
import { createSlice } from './createSlice';

export interface RollbacksStore {
  rollbacks: readonly Rollback[];
  since: string;
  installedAt: string;
  failures: Readonly<Record<string, string>>;
  problems: readonly ReportedProblem[];
  rollBack: (target: { id: string; projectId: string; failure?: string; by?: string }, reason: string) => void;
}

export const [useRollbacksStore, provideRollbacks] = createSlice<RollbacksStore>('rollbacks');
