import { useCallback, useMemo, useState } from 'react';
import { api, NoAnswerError } from '@/api/client';
import { isSameOrUnknown } from '@/domain/updates';
import type { UpdatesStore } from '@/store/updates';
import { useLiveData } from './useLiveData';

const CHECK_MS = 130_000;

type Version = UpdatesStore['version'];
type RunningVersion = Extract<Version, { status: 'ready' }>['value'];

function versionOf(data: RunningVersion | null, problem: unknown): Version {
  if (problem !== null && !(problem instanceof NoAnswerError))
    return { status: 'unavailable', reason: problem instanceof Error ? problem.message : 'The version could not be loaded.' };
  return data === null ? { status: 'loading' } : { status: 'ready', value: data };
}

export function useApiUpdates(): UpdatesStore {
  const { data, problem, refresh } = useLiveData(api.updates, { everyMs: 10_000 });
  const [lastVersion, setLastVersion] = useState(data);
  const [firstCommit, setFirstCommit] = useState<string | null>(null);
  if (data !== null && data !== lastVersion && isSameOrUnknown(firstCommit, data.commit)) {
    setLastVersion(data);
    setFirstCommit(firstCommit ?? data.commit);
  }

  const checkNow = useCallback(async () => {
    await api.checkForUpdates(AbortSignal.timeout(CHECK_MS));
    await refresh();
  }, [refresh]);

  return useMemo(() => ({ version: versionOf(data, problem), lastVersion, checkNow }), [data, problem, lastVersion, checkNow]);
}
