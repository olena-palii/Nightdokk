import { CHANGE_SIZE_NAMES, withSizeToggled } from '@/domain/changeSizes';
import { PROJECT_AREA_NAMES, withAreaToggled } from '@/domain/projectAreas';
import { AreaLabels } from '@/features/area-labels/AreaLabels';
import type { StageStepConfig } from '@/features/stage-config/stageData';
import { Badge, InfoHint } from '@/ui';
import { ChipsField } from './ChipsField';

export function StepConditions({ step }: { step: StageStepConfig }) {
  return (
    <>
      {step.areas ? (
        <div role="group" aria-label={`Areas of ${step.name}`} className="flex flex-wrap items-center gap-1.5 pl-6">
          <span className="text-text-muted">Areas:</span>
          <AreaLabels areas={step.areas} />
        </div>
      ) : null}
      {step.sizes ? (
        <div role="group" aria-label={`PR sizes of ${step.name}`} className="flex flex-wrap items-center gap-1.5 pl-6">
          <span className="text-text-muted">PR size:</span>
          {step.sizes.map((size) => (
            <Badge key={size} tone="quiet" mark={false}>
              {size}
            </Badge>
          ))}
        </div>
      ) : null}
    </>
  );
}

export function StepConditionFields({ step, onChange }: { step: StageStepConfig; onChange: (next: StageStepConfig) => void }) {
  return (
    <>
      <ChipsField
        title="Areas"
        label={`Areas for ${step.name}`}
        options={PROJECT_AREA_NAMES}
        chosen={step.areas ?? []}
        onToggle={(area) => onChange({ ...step, areas: withAreaToggled(step.areas, area) })}
      />
      <ChipsField
        title="PR size"
        label={`PR sizes for ${step.name}`}
        options={CHANGE_SIZE_NAMES}
        chosen={step.sizes ?? []}
        onToggle={(size) => onChange({ ...step, sizes: withSizeToggled(step.sizes, size) })}
        hint={
          <InfoHint label={`About PR sizes for ${step.name}`}>
            Lines added plus deleted: xs under 10, s 10 to 99, m 100 to 299, l 300 to 699, xl 700 or more. With none chosen, the step runs
            for every size.
          </InfoHint>
        }
      />
    </>
  );
}
