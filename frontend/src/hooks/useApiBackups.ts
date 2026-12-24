import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '@/api/client';
import type { AutoBackup, BackupsStore } from '@/store/backups';

export function useApiBackups(): BackupsStore {
  const [autoBackup, setState] = useState<AutoBackup>({ status: 'loading' });

  useEffect(() => {
    let left = false;
    api.backupSettings().then(
      (saved) => {
        if (!left) setState({ status: 'ready', enabled: saved.auto_backup });
      },
      (error: unknown) => {
        if (!left) setState({ status: 'unavailable', reason: error instanceof Error ? error.message : String(error) });
      },
    );
    return () => {
      left = true;
    };
  }, []);

  const setAutoBackup = useCallback(async (enabled: boolean) => {
    const saved = await api.changeBackupSettings({ auto_backup: enabled });
    setState({ status: 'ready', enabled: saved.auto_backup });
  }, []);

  return useMemo(() => ({ autoBackup, setAutoBackup }), [autoBackup, setAutoBackup]);
}
