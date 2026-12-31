import { ChartNoAxesGantt, Columns3, Layers, List, SignalHigh, Split, type LucideIcon } from 'lucide-react';
import { Button, cx } from '@/ui';

const BOARD_VIEWS = [
  { id: 'story', label: 'Story', icon: Layers },
  { id: 'priority', label: 'Priority', icon: SignalHigh },
  { id: 'blocks', label: 'Blocks', icon: Split },
  { id: 'status', label: 'Status', icon: Columns3 },
  { id: 'list', label: 'List', icon: List },
  { id: 'timeline', label: 'Timeline', icon: ChartNoAxesGantt },
] as const satisfies readonly { id: string; label: string; icon: LucideIcon }[];

export type BoardView = (typeof BOARD_VIEWS)[number]['id'];

export function BoardViewButtons({ view, onChange }: { view: BoardView; onChange: (view: BoardView) => void }) {
  return (
    <div className="flex items-center gap-0.5" role="group" aria-label="Board view">
      {BOARD_VIEWS.map(({ id, label, icon: Icon }) => {
        const selected = id === view;
        return (
          <Button
            key={id}
            size="sm"
            variant={selected ? 'secondary' : 'ghost'}
            aria-pressed={selected}
            title={label}
            onClick={() => onChange(id)}>
            <Icon size={14} aria-hidden />
            <span className={cx(!selected && 'max-sm:sr-only')}>{label}</span>
          </Button>
        );
      })}
    </div>
  );
}
