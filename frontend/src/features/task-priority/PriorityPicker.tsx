import { Minus, OctagonAlert, SignalHigh, SignalLow, SignalMedium, SignalZero, type LucideIcon } from 'lucide-react';
import { priorities, priorityLabel, type Priority } from '@/domain/priority';
import { PRIORITY_TONE } from '@/features/priority-badge/priorityTone';
import { badgeLook, cx, Select } from '@/ui';

const NONE = 'none';
type PriorityChoice = Priority | typeof NONE;
const CHOICES: readonly PriorityChoice[] = [...priorities, NONE];

const PRIORITY_ICONS: Record<PriorityChoice, LucideIcon> = {
  P0: OctagonAlert,
  P1: SignalHigh,
  P2: SignalMedium,
  P3: SignalLow,
  P4: SignalZero,
  none: Minus,
};

export interface PriorityPickerProps {
  priority: Priority | null;
  taskTitle: string;
  onChange: (priority: Priority | null) => void;
}

export function PriorityPicker({ priority, taskTitle, onChange }: PriorityPickerProps) {
  const choice: PriorityChoice = priority ?? NONE;
  return (
    <Select
      variant="quiet"
      aria-label={`Priority of ${taskTitle}`}
      value={choice}
      options={CHOICES.map((value) => {
        const Icon = PRIORITY_ICONS[value];
        return { value, label: value === NONE ? priorityLabel(null) : value, icon: <Icon size={14} aria-hidden /> };
      })}
      onChange={(value) => onChange(priorities.find((item) => item === value) ?? null)}
      className={cx(
        'shrink-0',
        priority === null
          ? 'text-text-faint'
          : cx(
              '[&>button]:rounded-badge [&>button]:font-bold [&>button:hover]:bg-current/10 [&>button]:-m-px [&>button]:w-[calc(100%+2px)] [&>button]:px-badge-x [&>button]:py-badge-y [&>button>svg:first-child]:hidden [&>button>svg]:text-inherit',
              badgeLook(PRIORITY_TONE[priority]),
            ),
      )}
    />
  );
}
