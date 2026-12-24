import { useRef, useState } from 'react';

export function useSave(failure: string) {
  const busy = useRef(false);
  const [saving, setSaving] = useState<{ error: string | null; sending: boolean }>({ error: null, sending: false });
  const save = (action: () => Promise<void>, onDone: () => void) => {
    if (busy.current) return;
    busy.current = true;
    setSaving({ error: null, sending: true });
    action().then(onDone, (error: unknown) => {
      busy.current = false;
      setSaving({ error: error instanceof Error ? error.message : failure, sending: false });
    });
  };
  return { ...saving, save };
}
