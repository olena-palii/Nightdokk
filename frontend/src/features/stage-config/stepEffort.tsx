import { effortLabel, type EffortLevel } from '@/domain/effort';
import { runModels } from '@/domain/types';
import { Select, type SelectOption } from '@/ui';
import type { ModelPick, StageModelId } from './stageData';

export function effortOptions(model: StageModelId): readonly SelectOption<EffortLevel>[] {
  return runModels[model].efforts.map((level) => ({ value: level, label: effortLabel(level) }));
}

export function withModel<T extends { model: StageModelId; effort?: EffortLevel; fallback?: ModelPick }>(step: T, model: StageModelId): T {
  const fallback = step.fallback && runModels[step.fallback.model].provider === runModels[model].provider ? undefined : step.fallback;
  const { efforts, defaultEffort } = runModels[model];
  const kept = fallback === step.fallback ? step : { ...step, fallback };
  if (step.effort === undefined) return { ...kept, model };
  const effort = (efforts as readonly EffortLevel[]).includes(step.effort) ? step.effort : defaultEffort;
  return { ...kept, model, effort };
}

export function EffortSelect({
  label,
  step,
  compact = false,
  onChange,
}: {
  label: string;
  step: { model: StageModelId; effort?: EffortLevel };
  compact?: boolean;
  onChange: (effort: EffortLevel) => void;
}) {
  if (!step.effort) return null;
  return (
    <label className="inline-flex items-center gap-1.5 text-style-caption">
      <span className="text-text-muted">Effort</span>
      <Select
        variant={compact ? 'quiet' : 'field'}
        aria-label={label}
        value={step.effort}
        options={effortOptions(step.model)}
        onChange={onChange}
      />
    </label>
  );
}
