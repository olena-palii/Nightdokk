import { useState } from 'react';
import { useSaveNotice, type SavedChange } from '@/ui';
import { Problem } from './SettingRow';

export function useSaving() {
  const notifySaved = useSaveNotice();
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const save = async (change: () => Promise<void>, notice: SavedChange) => {
    setSaving(true);
    setFailure(null);
    try {
      await change();
      notifySaved(notice);
    } catch (error) {
      setFailure(error instanceof Error ? error.message : String(error));
    } finally {
      setSaving(false);
    }
  };
  return { saving, save, problem: failure ? <Problem>The change was not saved: {failure}</Problem> : null };
}
