import type { RunningVersion } from '@/domain/updates';
import { createSlice } from './createSlice';
import type { SavedSetting } from './savedSetting';

export interface UpdatesStore {
  version: SavedSetting<RunningVersion>;
  lastVersion: RunningVersion | null;
  checkNow: () => Promise<void>;
}

export const [useUpdatesStore, provideUpdates] = createSlice<UpdatesStore>('updates');
