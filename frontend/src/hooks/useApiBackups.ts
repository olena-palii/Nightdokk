import { useCallback, useMemo } from 'react';
import { api } from '@/api/client';
import type { BackupsStore } from '@/store/backups';
import { useApiSetting } from './useApiSetting';

const loadAutoBackup = async () => (await api.backupSettings()).auto_backup;

export function useApiBackups(): BackupsStore {
  const [autoBackup, changed] = useApiSetting(loadAutoBackup);

  const setAutoBackup = useCallback(
    async (enabled: boolean) => changed((await api.changeBackupSettings({ auto_backup: enabled })).auto_backup),
    [changed],
  );

  return useMemo(() => ({ autoBackup, setAutoBackup }), [autoBackup, setAutoBackup]);
}
