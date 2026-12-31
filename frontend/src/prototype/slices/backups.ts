import type { BackupsStore } from '@/store/backups';
import { useMockSetting } from './mockSetting';

export function useMockBackups(): { store: BackupsStore } {
  const [autoBackup, setAutoBackup] = useMockSetting(true);
  return { store: { autoBackup, failure: null, setAutoBackup } };
}
