import { goesOn, type Installation, type InstallationView } from '@/domain/installation';
import { createSlice } from './createSlice';

export interface InstallationStore {
  installation: InstallationView;
  lastRead: Installation | null;
  starting: boolean;
  startProblem: string | null;
  startUpdate: () => void;
}

export const [useInstallationStore, provideInstallation] = createSlice<InstallationStore>('installation');

export function useIsUpdating(): boolean {
  const { installation, starting } = useInstallationStore();
  return starting || goesOn(installation);
}
