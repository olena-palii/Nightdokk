import { effortLabel, type EffortLevel } from '@/domain/effort';
import { nearestEffort, type ModelChoice } from '@/domain/models';
import { runModels, type RunModelId } from '@/domain/types';
import { Select, type SelectOption } from '@/ui';

export function effortOptions(model: RunModelId): readonly SelectOption<EffortLevel>[] {
  return runModels[model].efforts.map((level) => ({ value: level, label: effortLabel(level) }));
}

export function withModel<T extends { model: ModelChoice; effort?: EffortLevel }>(step: T, model: ModelChoice, resolved: RunModelId): T {
  if (step.effort === undefined) return { ...step, model };
  const { efforts, defaultEffort } = runModels[resolved];
  const effort = (efforts as readonly EffortLevel[]).includes(step.effort) ? step.effort : defaultEffort;
  return { ...step, model, effort };
}

export function EffortSelect({
  label,
  step,
  compact = false,
  listNote,
  onChange,
}: {
  label: string;
  step: { model: RunModelId; effort?: EffortLevel };
  compact?: boolean;
  listNote?: string | undefined;
  onChange: (effort: EffortLevel) => void;
}) {
  if (!step.effort) return null;
  return (
    <label className="inline-flex items-center gap-1.5 text-style-caption">
      <span className="text-text-muted">Effort</span>
      <Select
        variant={compact ? 'quiet' : 'field'}
        aria-label={label}
        value={nearestEffort(step.effort, runModels[step.model].efforts)}
        options={effortOptions(step.model)}
        listNote={listNote}
        onChange={onChange}
      />
    </label>
  );
}
