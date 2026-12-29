import type { StatusTone } from './Badge';
import { Chip } from './Chip';

export interface FilterChipsProps<T extends string> {
  options: readonly { id: T; label: string; tone: StatusTone }[];
  only: T | null;
  onToggle: (id: T) => void;
}

export function FilterChips<T extends string>({ options, only, onToggle }: FilterChipsProps<T>) {
  return (
    <div role="group" aria-label="Show only" className="flex flex-wrap gap-2">
      {options.map(({ id, label, tone }) => (
        <Chip key={id} selected={only === id} tone={tone} onClick={() => onToggle(id)}>
          {label}
        </Chip>
      ))}
    </div>
  );
}
