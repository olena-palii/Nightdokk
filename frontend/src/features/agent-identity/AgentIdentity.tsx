import { effortLabel } from '@/domain/effort';
import { modelName, runModels, type ModelRecord, type Run } from '@/domain/types';
import { ProviderLabel } from '@/features/ai-limits/ProviderLabel';
import { DefinitionLink } from '@/features/definition-link/DefinitionLink';

type ModelRun = ModelRecord & Pick<Run, 'effort'>;

export function modelEffortText(step: ModelRun): string {
  return `${modelName(step.model, step.modelVersion)} · ${effortLabel(step.effort)}`;
}

export function ModelEffort({ step }: { step: ModelRun }) {
  return (
    <>
      <ProviderLabel provider={runModels[step.model].provider} />
      <span>{modelName(step.model, step.modelVersion)}</span>
      <span aria-hidden>·</span>
      <span>{effortLabel(step.effort)}</span>
    </>
  );
}

export function AgentIdentity({ run, understated = false }: { run: Run; understated?: boolean }) {
  const step = run.steps.filter((item) => item.state !== 'pending').at(-1);
  return (
    <span className="inline-flex flex-wrap items-center gap-x-1.5 text-style-caption">
      <ModelEffort step={step ?? run} />
      {step?.agent && (
        <>
          <span aria-hidden>·</span>
          <DefinitionLink name={step.agent} understated={understated} />
        </>
      )}
    </span>
  );
}
