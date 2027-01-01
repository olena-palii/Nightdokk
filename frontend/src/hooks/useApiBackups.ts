import { useCallback, useMemo, useRef, useState } from 'react';
import { api, NoAnswerError } from '@/api/client';
import type { BackupState } from '@/api/types';
import type { BackupsStore } from '@/store/backups';
import type { SavedSetting } from '@/store/savedSetting';
import { keepFresh, type FreshData } from './keepFresh';

const READ_AGAIN_MS = 30_000;
const loadBackups = (signal: AbortSignal) => api.backupSettings(signal);

export function useApiBackups(): BackupsStore {
  const [backups, setBackups] = useState<SavedSetting<BackupState>>({ status: 'loading' });
  const reading = useRef<FreshData | null>(null);
  const show = useCallback((value: BackupState) => setBackups({ status: 'ready', value }), []);

  const setAutoBackup = useCallback(
    async (enabled: boolean) => {
      try {
        show(await api.changeBackupSettings({ auto_backup: enabled }));
      } finally {
        reading.current?.readAgain();
      }
    },
    [show],
  );

  const watch = useCallback(() => {
    setBackups({ status: 'loading' });
    const fresh = keepFresh({
      read: loadBackups,
      everyMs: READ_AGAIN_MS,
      onData: show,
      onProblem: (error) => {
        if (error instanceof NoAnswerError) return;
        const reason = error instanceof Error ? error.message : String(error);
        setBackups({ status: 'unavailable', reason });
      },
    });
    reading.current = fresh;
    return () => {
      fresh.stop();
      reading.current = null;
    };
  }, [show]);

  return useMemo(() => {
    const autoBackup: SavedSetting<boolean> = backups.status === 'ready' ? { status: 'ready', value: backups.value.auto_backup } : backups;
    return { autoBackup, failure: backups.status === 'ready' ? backups.value.failure : null, setAutoBackup, watch };
  }, [backups, setAutoBackup, watch]);
}
