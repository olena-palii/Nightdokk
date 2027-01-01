import { useState } from 'react';

interface Attempt {
  of: string;
  sending: boolean;
  problem: string | null;
}

export const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function useSending(of: string) {
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const current = attempt?.of === of ? attempt : null;
  const sending = current?.sending ?? false;
  const send = async (action: () => Promise<void>): Promise<boolean> => {
    if (sending) return false;
    const finish = (problem: string | null) => setAttempt((latest) => (latest?.of === of ? { of, sending: false, problem } : latest));
    setAttempt({ of, sending: true, problem: null });
    try {
      await action();
      finish(null);
      return true;
    } catch (error) {
      finish(messageOf(error));
      return false;
    }
  };
  return { sending, problem: current?.problem ?? null, send };
}
