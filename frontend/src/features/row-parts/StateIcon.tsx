import type { StageBoxState } from '@/domain/stages';
import { STATE_ICONS } from '@/ui';

export function StateIcon({ state, label }: { state: StageBoxState; label?: string }) {
  const Icon = STATE_ICONS[state];
  return (
    <span
      className="state-color flex"
      data-phase={state}
      {...(label ? { role: 'img', 'aria-label': label, title: label } : { 'aria-hidden': true })}>
      <Icon size={17} strokeWidth={1.5} aria-hidden />
    </span>
  );
}
