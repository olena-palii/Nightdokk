import { useCallback, useMemo, useState } from 'react';
import { api } from '@/api/client';
import type { UpdatesStore } from '@/store/updates';
import { useLiveData } from './useLiveData';

const CHECK_MS = 130_000;

type Version = UpdatesStore['version'];
type RunningVersion = Extract<Version, { status: 'ready' }>['value'];

function versionOf(data: RunningVersion | null, problem: unknown): Version {
  if (problem !== null)
    return { status: 'unavailable', reason: problem instanceof Error ? problem.message : 'The version could not be loaded.' };
  return data === null ? { status: 'loading' } : { status: 'ready', value: data };
}

export function useApiUpdates(): UpdatesStore {
  const { data, problem, change } = useLiveData(api.updates, { everyMs: 10_000 });
  const [checking, setChecking] = useState(false);
  const [checkProblem, setCheckProblem] = useState<string | null>(null);

  const checkedAt = data?.checked_at ?? null;
  const [seenCheck, setSeenCheck] = useState(checkedAt);
  if (checkedAt !== null && seenCheck !== checkedAt) {
    setSeenCheck(checkedAt);
    setCheckProblem(null);
  }

  const checkNow = useCallback(async () => {
    setChecking(true);
    setCheckProblem(null);
    try {
      const checked = await api.checkForUpdates(AbortSignal.timeout(CHECK_MS));
      change(() => checked);
    } catch (error) {
      setCheckProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setChecking(false);
    }
  }, [change]);

  return useMemo(
    () => ({ version: versionOf(data, problem), checking, checkProblem, checkNow: () => void checkNow() }),
    [data, problem, checking, checkProblem, checkNow],
  );
}
