import { ownerOf } from './crewRegistry';
import { CrewPortrait, type CrewMember } from './CrewPortrait';
import { BADGE_BORDERS, BADGE_SURFACES, type StatusTone } from './Badge';
import { cx, focusRing } from './cx';
import { Panel } from './Panel';

export interface RobotBubbleProps {
  label: string;
  tone: StatusTone;
  onClick: () => void;
  member?: CrewMember;
  name?: string;
}

export function RobotBubble({ label, tone, onClick, member = ownerOf('boards'), name }: RobotBubbleProps) {
  return (
    <button type="button" onClick={onClick} data-signal={tone} className={cx('worker-call', focusRing)}>
      <div className="grid justify-items-center" data-member={member}>
        <CrewPortrait member={member} />
        {name ? (
          <small aria-hidden="true" className="text-fine text-text-secondary">
            {name}
          </small>
        ) : null}
      </div>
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
