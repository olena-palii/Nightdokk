import { createSlice } from './createSlice';

export type AutoBackup = { status: 'loading' } | { status: 'ready'; enabled: boolean } | { status: 'unavailable'; reason: string };

export interface BackupsStore {
  autoBackup: AutoBackup;
  setAutoBackup: (enabled: boolean) => Promise<void>;
}

export const [useBackupsStore, provideBackups] = createSlice<BackupsStore>('backups');
