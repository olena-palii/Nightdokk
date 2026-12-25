import { createSlice } from './createSlice';
import type { SavedSetting } from './savedSetting';

export interface BackupsStore {
  autoBackup: SavedSetting<boolean>;
  setAutoBackup: (enabled: boolean) => Promise<void>;
}

export const [useBackupsStore, provideBackups] = createSlice<BackupsStore>('backups');
