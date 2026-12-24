import type { StageLimits } from './stageData';
import { NumberField } from '@/ui';

type LimitKey = keyof StageLimits;

const FIELDS: Record<LimitKey, { title: string; label: string; suffix: string; step: number; scale: number; width: string }> = {
  maxRounds: { title: 'Max rounds', label: 'max rounds', suffix: 'rounds', step: 1, scale: 1, width: 'w-36' },
  maxStarts: { title: 'Starts per run', label: 'starts per run', suffix: '', step: 1, scale: 1, width: 'w-36' },
  maxMinutes: { title: 'Max time', label: 'max minutes', suffix: 'min', step: 5, scale: 1, width: 'w-36' },
  maxTokens: { title: 'Max tokens', label: 'max tokens', suffix: 'k tok', step: 10, scale: 1000, width: 'w-40' },
};

export function LimitsEditor({
  labelPrefix,
  limits,
  fields,
  onChange,
}: {
  labelPrefix: string;
  limits?: StageLimits;
  fields: readonly LimitKey[];
  onChange: (next: StageLimits) => void;
}) {
  const current = limits ?? {};

  return (
    <div className="flex flex-wrap items-center gap-3 text-style-caption">
      {fields.map((key) => {
        const field = FIELDS[key];
        return (
          <div key={key} className="inline-flex items-center gap-2">
            <span className="text-text-muted">{field.title}</span>
            <NumberField
              label={`${labelPrefix} ${field.label}`}
              min={0}
              step={field.step}
              suffix={field.suffix}
              value={Math.round((current[key] ?? 0) / field.scale)}
              className={field.width}
              onChange={(value) => onChange({ ...current, [key]: value > 0 ? value * field.scale : undefined })}
            />
          </div>
        );
      })}
    </div>
  );
}
