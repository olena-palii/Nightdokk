import type { RunningVersion } from '@/domain/updates';
import { createSlice } from './createSlice';
import type { SavedSetting } from './savedSetting';

export interface UpdatesStore {
  version: SavedSetting<RunningVersion>;
  checkNow: () => Promise<void>;
}

export const [useUpdatesStore, provideUpdates] = createSlice<UpdatesStore>('updates');
