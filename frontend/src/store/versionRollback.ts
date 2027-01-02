import type { RollbackWarning, VersionRollback } from '@/domain/versionRollback';
import { createSlice } from './createSlice';

export interface VersionRollbackStore {
  offer: VersionRollback;
  rolledBack: boolean;
  repaired: boolean;
  next: RollbackWarning;
  rollBack: () => void;
}

export const [useVersionRollbackStore, provideVersionRollback] = createSlice<VersionRollbackStore>('versionRollback');
