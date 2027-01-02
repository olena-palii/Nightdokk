import { runModels } from '@/domain/types';
import { useModelOptions } from '@/features/model-options/useModelOptions';
import { EffortSelect } from '@/features/stage-config/stepEffort';
import type { StageModelId, StageStepConfig } from '@/features/stage-config/stageData';
import { Select } from '@/ui';

const NONE = 'none';

export function FallbackFields({
  name,
  step,
  onChange,
}: {
  name: string;
  step: StageStepConfig;
  onChange: (next: StageStepConfig) => void;
}) {
  const modelOptions = useModelOptions();
  const others = modelOptions.filter(({ value }) => runModels[value].provider !== runModels[step.model].provider);
  const { fallback } = step;
  const pick = (value: StageModelId | typeof NONE) =>
    onChange({
      ...step,
      fallback: value === NONE ? undefined : { model: value, effort: runModels[value].defaultEffort },
    });

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <label className="inline-flex items-center gap-1.5 text-style-caption">
        <span className="text-text-muted">Fallback</span>
        <Select<StageModelId | typeof NONE>
          aria-label={`${name} fallback`}
          value={fallback?.model ?? NONE}
          options={[{ value: NONE, label: 'None, wait' }, ...others]}
          onChange={pick}
        />
      </label>
      {fallback ? (
        <EffortSelect
          label={`${name} fallback effort`}
          step={fallback}
          onChange={(effort) => onChange({ ...step, fallback: { ...fallback, effort } })}
        />
      ) : null}
    </div>
  );
}
