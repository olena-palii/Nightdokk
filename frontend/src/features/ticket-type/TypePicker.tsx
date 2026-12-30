import type { TicketType } from '@/domain/types';
import { TypeIcon } from '@/features/task-type/TypeIcon';
import { Select } from '@/ui';

const LABELS: Record<TicketType, string> = { task: 'Task', bug: 'Bug', story: 'Story' };

const TYPES: readonly TicketType[] = ['task', 'bug', 'story'];

export interface TypePickerProps {
  type: TicketType;
  title: string;
  iconOnly?: boolean;
  onChange: (type: TicketType) => void;
}

export function TypePicker({ type, title, iconOnly = false, onChange }: TypePickerProps) {
  return (
    <Select
      variant="quiet"
      iconOnly={iconOnly}
      aria-label={`Type of ${title}`}
      value={type}
      options={TYPES.map((value) => ({ value, label: LABELS[value], icon: <TypeIcon type={value} /> }))}
      onChange={onChange}
      className="shrink-0"
    />
  );
}
