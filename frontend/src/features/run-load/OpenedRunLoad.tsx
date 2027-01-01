import type { RunStep } from '@/domain/runDetails';
import { useRunResourcesStore } from '@/store/runResources';
import { ContainerLoadSection } from './RunLoad';

export function OpenedRunLoad({ steps }: { steps: readonly RunStep[] }) {
  const { load } = useRunResourcesStore();
  if (!load) return null;
  const place = (stepId: string) => {
    const step = steps.find((item) => item.id === stepId);
    return step ? `${step.step_id ?? step.title} · ${step.agent}` : stepId;
  };
  return <ContainerLoadSection load={load} place={place} />;
}
