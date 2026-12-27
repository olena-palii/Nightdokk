import type { InstallationView } from '@/domain/installation';
import { createSlice } from './createSlice';

export interface InstallationStore {
  installation: InstallationView;
  startUpdate: () => Promise<void>;
}

export const [useInstallationStore, provideInstallation] = createSlice<InstallationStore>('installation');
