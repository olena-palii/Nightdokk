import { AgentIcon } from './AgentIcon';
import { cx, focusRing } from './cx';
import { SpeechBubble } from './SpeechBubble';

export interface RobotBubbleProps {
  ask: string | null;
  onClick: () => void;
}

export function RobotBubble({ ask, onClick }: RobotBubbleProps) {
  return (
    <button type="button" onClick={onClick} className={cx('worker-call', ask === null ? 'gap-1.5' : 'gap-3', focusRing)}>
      <AgentIcon />
      {ask === null ? <span className="text-style-caption text-text-muted">Agent</span> : <SpeechBubble>{ask}</SpeechBubble>}
    </button>
  );
}
