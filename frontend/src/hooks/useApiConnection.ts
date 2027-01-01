import { useEffect, useMemo, useRef, useState } from 'react';
import { api, NoAnswerError } from '@/api/client';
import type { ConnectionStore } from '@/store/connection';
import { keepFresh, readAllAgain } from './keepFresh';
import { onSilence } from './silence';

const POLL_MS = 5_000;
const SILENT_POLL_MS = 2_000;

export function useApiConnection(): ConnectionStore {
  const [silentSince, setSilentSince] = useState<number | null>(null);
  const isSilent = silentSince !== null;
  const wasSilent = useRef(false);

  useEffect(() => {
    if (wasSilent.current && !isSilent) readAllAgain();
    wasSilent.current = isSilent;
    const answers = () => setSilentSince(null);
    const isSilentNow = () => setSilentSince((since) => since ?? Date.now());
    const stopListening = onSilence(isSilentNow);
    const fresh = keepFresh({
      read: api.health,
      everyMs: isSilent ? SILENT_POLL_MS : POLL_MS,
      onData: answers,
      onProblem: (error) => {
        if (error instanceof NoAnswerError) isSilentNow();
        else answers();
      },
      explain: (problem) => problem,
    });
    return () => {
      stopListening();
      fresh.stop();
    };
  }, [isSilent]);

  return useMemo(() => ({ silentSince }), [silentSince]);
}
