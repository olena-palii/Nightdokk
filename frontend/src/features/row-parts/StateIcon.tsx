import {
  CircleAlert,
  CircleCheck,
  CircleDashed,
  CircleDot,
  CircleMinus,
  CirclePause,
  CircleSlash,
  CircleX,
  type LucideIcon,
} from 'lucide-react';
import type { StageBoxState } from '@/domain/stages';
import { InProgressIcon } from '@/ui';

const ICONS: Record<StageBoxState, LucideIcon> = {
  not_started: CircleDashed,
  working: InProgressIcon,
  needs_you: CircleAlert,
  review_ready: CircleDot,
  waiting: CirclePause,
  paused: CirclePause,
  failed: CircleX,
  done: CircleCheck,
  skipped: CircleSlash,
  cancelled: CircleMinus,
};

export function StateIcon({ state, label }: { state: StageBoxState; label?: string }) {
  const Icon = ICONS[state];
  return (
    <span
      className="state-color flex"
      data-phase={state}
      {...(label ? { role: 'img', 'aria-label': label, title: label } : { 'aria-hidden': true })}>
      <Icon size={17} strokeWidth={1.5} aria-hidden />
    </span>
  );
}
