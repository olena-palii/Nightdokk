import type { TicketType } from '@/domain/types';
import { TypeIcon } from '@/features/task-type/TypeIcon';
import { Select } from '@/ui';

const LABELS: Record<TicketType, string> = { task: 'Task', bug: 'Bug', story: 'Story' };

const TYPES: readonly TicketType[] = ['task', 'bug', 'story'];

export interface TypePickerProps {
  type: TicketType;
  title: string;
  iconOnly?: boolean;
  fixedReason?: string;
  onChange: (type: TicketType) => void;
}

export function TypePicker({ type, title, iconOnly = false, fixedReason, onChange }: TypePickerProps) {
  if (fixedReason && iconOnly)
    return (
      <span title={fixedReason} className="flex shrink-0">
        <TypeIcon type={type} />
        <span className="sr-only">{fixedReason}</span>
      </span>
    );
  if (fixedReason)
    return (
      <div className="min-w-0">
        <span className="flex items-center gap-1.5 text-style-body">
          <TypeIcon type={type} />
          {LABELS[type]}
        </span>
        <p className="text-style-caption">{fixedReason}</p>
      </div>
    );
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
