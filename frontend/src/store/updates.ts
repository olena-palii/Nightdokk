import type { RunningVersion } from '@/domain/updates';
import { createSlice } from './createSlice';
import type { SavedSetting } from './savedSetting';

export interface UpdatesStore {
  version: SavedSetting<RunningVersion>;
  checking: boolean;
  checkProblem: string | null;
  checkNow: () => void;
}

export const [useUpdatesStore, provideUpdates] = createSlice<UpdatesStore>('updates');
