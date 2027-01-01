import { useState } from 'react';
import { messageOf } from './useSending';

interface Refusal {
  runId: string;
  about: string;
  text: string;
}

export function useRefusal(runId: string) {
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const watch = async (about: string, label: string, action: () => Promise<void>) => {
    setRefusal(null);
    try {
      await action();
    } catch (error) {
      setRefusal({ runId, about, text: `${label}: ${messageOf(error)}` });
      throw error;
    }
  };
  return { refusal: refusal?.runId === runId ? refusal : null, watch };
}

export type RefusalWatch = ReturnType<typeof useRefusal>;
