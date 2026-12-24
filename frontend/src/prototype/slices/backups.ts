import { useMemo, useState } from 'react';
import type { BackupsStore } from '@/store/backups';

export function useMockBackups() {
  const [enabled, setEnabled] = useState(false);
  const store = useMemo<BackupsStore>(
    () => ({
      autoBackup: { status: 'ready', enabled },
      setAutoBackup: (next) => {
        setEnabled(next);
        return Promise.resolve();
      },
    }),
    [enabled],
  );
  return { store };
}
