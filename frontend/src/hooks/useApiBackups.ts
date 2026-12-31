import { useCallback, useMemo } from 'react';
import { api } from '@/api/client';
import type { BackupState } from '@/api/types';
import type { BackupsStore } from '@/store/backups';
import type { SavedSetting } from '@/store/savedSetting';
import { useApiSetting } from './useApiSetting';

const loadBackups = () => api.backupSettings();

export function useApiBackups(): BackupsStore {
  const [backups, changed] = useApiSetting<BackupState>(loadBackups);

  const setAutoBackup = useCallback(
    async (enabled: boolean) => changed(await api.changeBackupSettings({ auto_backup: enabled })),
    [changed],
  );

  return useMemo(() => {
    const autoBackup: SavedSetting<boolean> = backups.status === 'ready' ? { status: 'ready', value: backups.value.auto_backup } : backups;
    return { autoBackup, failure: backups.status === 'ready' ? backups.value.failure : null, setAutoBackup };
  }, [backups, setAutoBackup]);
}
