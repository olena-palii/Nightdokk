import { useMemo } from 'react';
import { api } from '@/api/client';
import type { UpdatesStore } from '@/store/updates';
import { useLiveData } from './useLiveData';

type Version = UpdatesStore['version'];
type RunningVersion = Extract<Version, { status: 'ready' }>['value'];

function versionOf(data: RunningVersion | null, problem: unknown): Version {
  if (problem !== null)
    return { status: 'unavailable', reason: problem instanceof Error ? problem.message : 'The version could not be loaded.' };
  return data === null ? { status: 'loading' } : { status: 'ready', value: data };
}

export function useApiUpdates(): UpdatesStore {
  const { data, problem } = useLiveData(api.updates, { everyMs: 10_000 });
  return useMemo(() => ({ version: versionOf(data, problem) }), [data, problem]);
}
