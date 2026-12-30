import { cx } from './cx';
import { Glyph } from './Glyph';

const GLYPH_SIZES = { plain: 18, tile: 20 } as const;

export interface AgentIconProps {
  frame?: keyof typeof GLYPH_SIZES;
}

export function AgentIcon({ frame = 'tile' }: AgentIconProps) {
  return (
    <span aria-hidden="true" className={cx('worker-icon', frame !== 'plain' && 'worker-tile')}>
      <Glyph name="agents" size={GLYPH_SIZES[frame]} />
    </span>
  );
}
