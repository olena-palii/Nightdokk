import { TriangleAlert } from 'lucide-react';
import { formatLoad, isNearCeiling, loadResources, loadShare, usageTone, stepPlace, type RunLoad as Load } from '@/domain/runLoad';
import type { Run } from '@/domain/types';
import { useRunLoadStore } from '@/store/runLoad';
import { InfoHint, Meter } from '@/ui';

const NAMES = { cpu: 'CPU', memoryGb: 'Memory' };

export function RunLoad({ run }: { run: Run }) {
  const { loadOf } = useRunLoadStore();
  const load = loadOf(run);
  if (!load) return null;
  const place = (stepId: string) => {
    const step = run.steps.find((item) => item.id === stepId);
    return step ? stepPlace(step) : stepId;
  };
  return <ContainerLoadSection load={load} place={place} />;
}

export function ContainerLoadSection({ load, place }: { load: Load; place: (stepId: string) => string }) {
  return (
    <section aria-label="Container load" className="space-y-3">
      <div className="flex items-center gap-1">
        <h3 className="text-style-overline">Container load</h3>
        <InfoHint label="About the container ceiling">
          <p>
            Each agent works in its own short-lived container. Your ceiling for one container is {load.ceiling.cpu} CPU and{' '}
            {load.ceiling.memoryGb} GB of memory.
          </p>
        </InfoHint>
      </div>
      {load.current && <CurrentLoad ceiling={load.ceiling} current={load.current} place={place(load.current.stepId)} />}
      <PeakLoad load={load} place={place} />
    </section>
  );
}

function CurrentLoad({ ceiling, current, place }: { ceiling: Load['ceiling']; current: NonNullable<Load['current']>; place: string }) {
  return (
    <div>
      <dl className="grid grid-cols-2 gap-x-4">
        {loadResources.map((resource) => {
          const value = current[resource];
          const share = value === null ? null : loadShare(value, ceiling[resource]);
          return (
            <div key={resource} className="min-w-0">
              <dt className="text-style-overline">{NAMES[resource]} now</dt>
              <dd className="mt-0.5 text-style-body tabular-nums">
                {formatLoad(resource, value, ceiling)}
                {share !== null && (
                  <Meter className="mt-1" value={Math.round(share)} label={`${NAMES[resource]} now`} tone={usageTone(share)} />
                )}
              </dd>
            </div>
          );
        })}
      </dl>
      <p className="mt-1 text-style-caption break-words">{place}</p>
    </div>
  );
}

function PeakLoad({ load, place }: { load: Load; place: (stepId: string) => string }) {
  return (
    <dl className="grid grid-cols-2 gap-x-4">
      {loadResources.map((resource) => {
        const { value, stepId } = load.peak[resource];
        return (
          <div key={resource} className="min-w-0">
            <dt className="text-style-overline">Peak {resource === 'cpu' ? 'CPU' : 'memory'}</dt>
            <dd className="mt-0.5 text-style-body tabular-nums">
              {formatLoad(resource, value, load.ceiling)}
              {stepId !== null && <span className="block text-style-caption break-words">{place(stepId)}</span>}
              {value !== null && isNearCeiling(value, load.ceiling[resource]) && (
                <span className="mt-0.5 flex items-center gap-1 text-style-caption text-attention-text">
                  <TriangleAlert size={14} aria-hidden className="shrink-0" />
                  Near the ceiling
                </span>
              )}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
