import type { BackupsStore } from '@/store/backups';
import { useMockSetting } from './mockSetting';

const watch = () => () => undefined;

export function useMockBackups(): { store: BackupsStore } {
  const [autoBackup, setAutoBackup] = useMockSetting(true);
  return { store: { autoBackup, failure: null, setAutoBackup, watch } };
}
