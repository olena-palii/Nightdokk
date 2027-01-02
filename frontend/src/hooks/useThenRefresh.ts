import { useCallback } from 'react';
import { api } from '@/api/client';

export function useThenRefresh(refresh: () => Promise<void>) {
  const thenRefresh = useCallback(
    async (action: () => Promise<unknown>) => {
      try {
        await action();
      } finally {
        await refresh();
      }
    },
    [refresh],
  );
  const answer = useCallback(
    (sessionId: string, question: number, text: string) => thenRefresh(() => api.reply(sessionId, question, text, [])),
    [thenRefresh],
  );
  return { thenRefresh, answer };
}
