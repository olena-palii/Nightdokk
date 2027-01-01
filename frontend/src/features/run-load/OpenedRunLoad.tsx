import { workLabel } from '@/domain/listedRuns';
import type { RunStep } from '@/domain/runDetails';
import { useRunResourcesStore } from '@/store/runResources';
import { ContainerLoadSection } from './RunLoad';

export function OpenedRunLoad({ steps }: { steps: readonly RunStep[] }) {
  const { load } = useRunResourcesStore();
  if (!load) return null;
  const place = (stepId: string) => {
    const index = steps.findIndex((item) => item.id === stepId);
    const step = steps[index];
    return step ? `${workLabel(steps, index)} · ${step.agent}` : stepId;
  };
  return <ContainerLoadSection load={load} place={place} />;
}
