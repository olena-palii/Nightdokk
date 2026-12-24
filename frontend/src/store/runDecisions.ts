import type { JournalEntry } from '@/domain/runDecisions';
import { createSlice } from './createSlice';

export interface RunDecisionsStore {
  journals: Readonly<Record<string, readonly JournalEntry[]>>;
}

export const [useRunDecisionsStore, provideRunDecisions] = createSlice<RunDecisionsStore>('run decisions');
