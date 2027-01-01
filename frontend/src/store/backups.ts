import { createSlice } from './createSlice';
import type { SavedSetting } from './savedSetting';

export interface BackupsStore {
  autoBackup: SavedSetting<boolean>;
  failure: string | null;
  setAutoBackup: (enabled: boolean) => Promise<void>;
  watch: () => () => void;
}

export const [useBackupsStore, provideBackups] = createSlice<BackupsStore>('backups');
