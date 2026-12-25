import type { BackupsStore } from '@/store/backups';
import { useMockSetting } from './mockSetting';

export function useMockBackups(): { store: BackupsStore } {
  const [autoBackup, setAutoBackup] = useMockSetting(false);
  return { store: { autoBackup, setAutoBackup } };
}
