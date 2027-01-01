import type { LogEntry } from '@/domain/sessionLog';
import { createSlice } from './createSlice';

export interface SessionLogStore {
  log: readonly LogEntry[];
}

export const [useSessionLogStore, provideSessionLog] = createSlice<SessionLogStore>('session log');
