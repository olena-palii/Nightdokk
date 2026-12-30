import {
  CircleCheck,
  CircleDashed,
  CircleDot,
  CircleMinus,
  CirclePause,
  CircleSlash,
  CircleX,
  MessageCircleQuestionMark,
  type LucideIcon,
} from 'lucide-react';
import { InProgressIcon } from './InProgressIcon';
import type { StageBoxState } from './stageStates';

export const STATE_ICONS: Record<StageBoxState, LucideIcon> = {
  not_started: CircleDashed,
  working: InProgressIcon,
  needs_you: MessageCircleQuestionMark,
  review_ready: CircleDot,
  waiting: CirclePause,
  paused: CirclePause,
  failed: CircleX,
  done: CircleCheck,
  skipped: CircleSlash,
  cancelled: CircleMinus,
};

export function StateMark({ state, size = 15 }: { state: StageBoxState; size?: number }) {
  const Icon = STATE_ICONS[state];
  return <Icon className="state-mark" size={size} aria-hidden="true" />;
}
