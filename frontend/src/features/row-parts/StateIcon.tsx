import type { LucideIcon } from 'lucide-react';
import type { StageBoxState } from '@/domain/stages';
import { STATE_ICONS } from '@/ui';

export interface StateIconProps {
  state: StageBoxState;
  label?: string;
  icon?: LucideIcon;
}

export function StateIcon({ state, label, icon: Icon = STATE_ICONS[state] }: StateIconProps) {
  return (
    <span
      className="state-color flex"
      data-phase={state}
      {...(label ? { role: 'img', 'aria-label': label, title: label } : { 'aria-hidden': true })}>
      <Icon size={17} strokeWidth={1.5} aria-hidden />
    </span>
  );
}
