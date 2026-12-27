import type { InstallationView } from '@/domain/installation';
import { createSlice } from './createSlice';

export interface InstallationStore {
  installation: InstallationView;
  starting: boolean;
  startProblem: string | null;
  startUpdate: () => void;
}

export const [useInstallationStore, provideInstallation] = createSlice<InstallationStore>('installation');
