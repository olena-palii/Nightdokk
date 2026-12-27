import type { ReactNode } from 'react';
import { Chip } from '@/ui';

export function ChipsField<T extends string>({
  title,
  label,
  options,
  chosen,
  onToggle,
  hint,
}: {
  title: string;
  label: string;
  options: readonly T[];
  chosen: readonly T[];
  onToggle: (value: T) => void;
  hint?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={label}>
      <span className="text-style-caption text-text-muted">{title}:</span>
      {hint}
      {options.map((value) => (
        <Chip key={value} selected={chosen.includes(value)} onClick={() => onToggle(value)}>
          {value}
        </Chip>
      ))}
    </div>
  );
}
