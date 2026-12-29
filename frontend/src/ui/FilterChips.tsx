import type { StatusTone } from './Badge';
import { Chip } from './Chip';

export interface FilterChipsProps<T extends string> {
  options: readonly { id: T; label: string; tone: StatusTone }[];
  only: T | null;
  onChange: (only: T | null) => void;
}

export function FilterChips<T extends string>({ options, only, onChange }: FilterChipsProps<T>) {
  return (
    <div role="group" aria-label="Show only" className="flex flex-wrap gap-2">
      {options.map(({ id, label, tone }) => (
        <Chip key={id} selected={only === id} tone={tone} onClick={() => onChange(only === id ? null : id)}>
          {label}
        </Chip>
      ))}
    </div>
  );
}
