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
  const last = useRef<SavedSetting<BackupState>>({ status: 'loading' });
  const reading = useRef<FreshData | null>(null);
  const keep = useCallback((state: SavedSetting<BackupState>) => {
    last.current = state;
    setBackups(state);
  }, []);
  const show = useCallback((value: BackupState) => keep({ status: 'ready', value }), [keep]);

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
    keep({ status: 'loading' });
    const fresh = keepFresh({
      read: loadBackups,
      everyMs: READ_AGAIN_MS,
      onData: show,
      onProblem: (error) => {
        const reason = error instanceof Error ? error.message : String(error);
        setBackups(error instanceof NoAnswerError ? last.current : { status: 'unavailable', reason });
      },
    });
    reading.current = fresh;
    return () => {
      fresh.stop();
      reading.current = null;
    };
  }, [keep, show]);

  return useMemo(() => {
    const autoBackup: SavedSetting<boolean> = backups.status === 'ready' ? { status: 'ready', value: backups.value.auto_backup } : backups;
    return { autoBackup, failure: backups.status === 'ready' ? backups.value.failure : null, setAutoBackup, watch };
  }, [backups, setAutoBackup, watch]);
}
