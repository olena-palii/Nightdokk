import { useCallback, useMemo, useRef } from 'react';
import { api } from '@/api/client';
import type { BackupState } from '@/api/types';
import type { BackupsStore } from '@/store/backups';
import type { SavedSetting } from '@/store/savedSetting';
import { keepFresh, type FreshData } from './keepFresh';
import { useApiSetting } from './useApiSetting';

const READ_AGAIN_MS = 30_000;
const loadBackups = () => api.backupSettings();
const keepShown = () => undefined;

export function useApiBackups(): BackupsStore {
  const [backups, changed] = useApiSetting<BackupState>(loadBackups);

  const reading = useRef<FreshData | null>(null);

  const setAutoBackup = useCallback(
    async (enabled: boolean) => {
      try {
        changed(await api.changeBackupSettings({ auto_backup: enabled }));
      } finally {
        reading.current?.readAgain();
      }
    },
    [changed],
  );

  const watch = useCallback(() => {
    const fresh = keepFresh({ read: loadBackups, everyMs: READ_AGAIN_MS, onData: changed, onProblem: keepShown });
    reading.current = fresh;
    return () => {
      fresh.stop();
      reading.current = null;
    };
  }, [changed]);

  return useMemo(() => {
    const autoBackup: SavedSetting<boolean> = backups.status === 'ready' ? { status: 'ready', value: backups.value.auto_backup } : backups;
    return { autoBackup, failure: backups.status === 'ready' ? backups.value.failure : null, setAutoBackup, watch };
  }, [backups, setAutoBackup, watch]);
}
