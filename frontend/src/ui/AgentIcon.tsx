import { cx } from './cx';
import { Face } from './Face';

const FACE_SIZES = { plain: 18, tile: 22 } as const;

export interface AgentIconProps {
  frame?: keyof typeof FACE_SIZES;
}

export function AgentIcon({ frame = 'tile' }: AgentIconProps) {
  return (
    <span aria-hidden="true" className={cx('worker-icon', frame !== 'plain' && 'worker-tile')}>
      <Face of="agent" size={FACE_SIZES[frame]} />
    </span>
  );
}
