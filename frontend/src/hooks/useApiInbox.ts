import { useCallback, useMemo } from 'react';
import { api } from '@/api/client';
import type { CapturedInboxStore } from '@/store/capturedInbox';
import { useLiveData } from './useLiveData';

function describe(problem: unknown) {
  if (problem === null) return null;
  return problem instanceof Error ? problem.message : 'The inbox could not be loaded.';
}

export function useApiInbox(shown: boolean): CapturedInboxStore {
  const { data, problem, change, readAgain } = useLiveData(api.inbox, { everyMs: shown ? 5_000 : null });

  const capture = useCallback(
    async (text: string) => {
      const saved = await api.captureToInbox({ text });
      change((items) => items && [saved, ...items.filter(({ id }) => id !== saved.id)]);
    },
    [change],
  );

  const dismiss = useCallback(
    async (id: string) => {
      await api.dismissInboxItem(id);
      change((items) => items && items.filter((item) => item.id !== id));
    },
    [change],
  );

  return useMemo(
    () => ({ items: data, problem: describe(problem), retry: readAgain, capture, dismiss }),
    [data, problem, readAgain, capture, dismiss],
  );
}
