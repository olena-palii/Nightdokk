import type { TicketType } from '@/domain/types';
import { TypeIcon } from '@/features/task-type/TypeIcon';
import { Select } from '@/ui';

const LABELS: Record<TicketType, string> = { task: 'Task', bug: 'Bug', story: 'Story' };

export interface TypePickerProps {
  type: TicketType;
  types: readonly TicketType[];
  fixedBecause: string | null;
  title: string;
  iconOnly?: boolean;
  onChange: (type: TicketType) => void;
}

export function TypePicker({ type, types, fixedBecause, title, iconOnly = false, onChange }: TypePickerProps) {
  if (types.length < 2) {
    return (
      <span title={fixedBecause ?? undefined} className="inline-flex shrink-0 items-center gap-1.5 text-style-body">
        <TypeIcon type={type} title={fixedBecause ?? undefined} />
        {iconOnly ? null : LABELS[type]}
      </span>
    );
  }
  return (
    <Select
      variant="quiet"
      iconOnly={iconOnly}
      aria-label={`Type of ${title}`}
      value={type}
      options={types.map((value) => ({ value, label: LABELS[value], icon: <TypeIcon type={value} /> }))}
      onChange={onChange}
      className="shrink-0"
    />
  );
}
