import { useEffect, useMemo, useState } from 'react';
import { api } from '@/api/client';
import type { UpdatesStore } from '@/store/updates';

const POLL_MS = 10_000;

export function useApiUpdates(): UpdatesStore {
  const [version, setVersion] = useState<UpdatesStore['version']>({ status: 'loading' });

  useEffect(() => {
    let left = false;
    const show = (next: UpdatesStore['version']) => {
      if (!left) setVersion(next);
    };
    const load = () =>
      api.updates().then(
        (value) => show({ status: 'ready', value }),
        (error: unknown) => show({ status: 'unavailable', reason: error instanceof Error ? error.message : String(error) }),
      );
    void load();
    const timer = window.setInterval(() => void load(), POLL_MS);
    return () => {
      left = true;
      window.clearInterval(timer);
    };
  }, []);

  return useMemo(() => ({ version }), [version]);
}
