import { api } from '@/api/client';
import { summarizeLoad, type ContainerLoad, type RunLoad } from '@/domain/runLoad';
import type { RunResourcesStore } from '@/store/runResources';
import { useLiveData } from './useLiveData';

const EVERY_MS = 10_000;
const GB = 1024 ** 3;

type Resources = Awaited<ReturnType<typeof api.runResources>>;
type Measured = Resources['sessions'][number]['peak'];

const readResources = (signal: AbortSignal, runId: string) => api.runResources(runId, signal);

const inGb = (bytes: number) => bytes / GB;

function loadOf({ cpu, memory_bytes }: Measured): ContainerLoad {
  return { cpu, memoryGb: memory_bytes === null ? null : inGb(memory_bytes) };
}

function summary(resources: Resources, current: boolean): RunLoad | null {
  const { ceiling, sessions } = resources;
  if (ceiling === null) return null;
  return summarizeLoad(
    { cpu: ceiling.cpus, memoryGb: inGb(ceiling.memory_bytes) },
    sessions.map((session) => ({
      stepId: session.session_id,
      peak: loadOf(session.peak),
      current: current && session.current ? loadOf(session.current) : null,
    })),
  );
}

export function useApiRunResources(runId: string | null, shown = true): RunResourcesStore {
  const { data, problem } = useLiveData(readResources, { of: runId, paused: !shown, everyMs: EVERY_MS });
  return { load: data === null ? null : summary(data, problem === null) };
}
