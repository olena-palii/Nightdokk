import { isReadyForYou, isRequest } from '@/domain/attention';
import { soundEvents, type ProviderLimit, type Run, type SoundEvent } from '@/domain/types';

const LOW_LIMIT_PCT = 20;

export type SoundSources = Record<SoundEvent, ReadonlyMap<string, string | null>>;

export function soundSources(runs: readonly Run[], limits: readonly ProviderLimit[]): SoundSources {
  const byProject = (matching: readonly Run[]) => new Map(matching.map((run) => [run.id, run.projectId]));
  return {
    request: byProject(runs.filter(isRequest)),
    ready: byProject(runs.filter(isReadyForYou)),
    limit: new Map(
      limits.flatMap(({ provider, windows }) =>
        (windows ?? [])
          .filter((window) => window.remainingPct < LOW_LIMIT_PCT)
          .map((window) => [`${provider} ${window.kind}`, null] as const),
      ),
    ),
  };
}

export function newSoundEvents(
  previous: SoundSources,
  current: SoundSources,
  isProjectVisible: (projectId: string | null) => boolean,
): SoundEvent[] {
  return soundEvents.filter((event) =>
    [...current[event]].some(([id, projectId]) => !previous[event].has(id) && isProjectVisible(projectId)),
  );
}
