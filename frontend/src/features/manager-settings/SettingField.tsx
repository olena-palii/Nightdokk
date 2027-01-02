import type { ManagerSettings } from '@/domain/managers';
import { NumberField } from '@/ui';

type Change = (patch: Partial<ManagerSettings>) => void;

export const MAX_RUNS = 'Most runs at once';

export function MaxRunsField({ value, onChange, label = MAX_RUNS }: { value: number; onChange: Change; label?: string }) {
  return (
    <div className="w-32">
      <NumberField label={label} aria-label={label} value={value} min={1} max={20} onChange={(maxRuns) => onChange({ maxRuns })} />
    </div>
  );
}
