import { AgentIcon } from './AgentIcon';
import { BADGE_BORDERS, BADGE_SURFACES, type StatusTone } from './Badge';
import { cx, focusRing } from './cx';
import { Panel } from './Panel';

export interface RobotBubbleProps {
  label: string;
  tone: StatusTone;
  onClick: () => void;
}

export function RobotBubble({ label, tone, onClick }: RobotBubbleProps) {
  return (
    <button type="button" onClick={onClick} data-signal={tone} className={cx('worker-call', focusRing)}>
      <AgentIcon />
      <Panel as="span" className={cx('relative min-w-0 px-2.5 py-1 text-left', BADGE_SURFACES[tone], BADGE_BORDERS[tone])}>
        <span
          aria-hidden="true"
          className="absolute top-1/2 -left-[5px] h-2 w-2 -translate-y-1/2 rotate-45 border-b border-l border-inherit bg-inherit"
        />
        <span className="relative">{label}</span>
      </Panel>
    </button>
  );
}
